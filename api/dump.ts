import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { buildReceipt, dayStart, localDay, type ReceiptInput } from '../shared/receipt.js';
import { accountDump, GPS_REASON } from './_lib/accountant.js';
import { clean, fallbackPart, hasRisk, MAX_CHARS, partRows, plainLine, realParts, saveWishlist } from './_lib/apply.js';
import { checkMission, supabaseCheckStore, type CheckDone } from './_lib/checks.js';
import { admin, levelFields, must, requireUser, todayEarnings, tzOffset, walletTotal } from './_lib/http.js';
import { cityNear, locate, nextLocation, readGps, readLocation } from './_lib/locator.js';
import { applyMemory, loadMemory, planMemory, runMemoryAgent } from './_lib/memory.js';
import { applyMissions, ensureDailies, loadOpenMissions, planMissions, runMissionsAgent } from './_lib/missions.js';
import { loadDailies, loadRules, preCheck, similarity, type RecentDump } from './_lib/rules.js';
import { sortDump, sorterModel, type RouteAgent, type Sorted } from './_lib/sorter.js';
import { signedUrl, uploadSlot } from './_lib/jobs.js';
import { dropRewardBoxes, itemPrice } from './_lib/tools/makeObject.js';

const DUMP_PHOTO = /^[0-9a-f-]{36}\/dump-photos\/[0-9a-f-]{36}\.jpg$/i;

// POST /api/dump (agent v2, brief 03b):
// pre-check -> sorter (signals, route, place, event, response) -> the named agents in parallel
// (memory, missions, locator) -> accountant (code) -> receipt. The response is stored, not returned.
// A failing agent is skipped and logged; the others still apply.

const fail = (what: string, err: unknown) =>
  console.error(`[dump] ${what} failed, skipped:`, err instanceof Error ? err.message : 'unknown');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    // 03f: a photo goes up first, into a one-time slot, then comes with the text
    if (body.action === 'photo') return res.status(200).json(await uploadSlot(`${userId}/dump-photos/${randomUUID()}.jpg`));
    const photoPath = typeof body.photo_path === 'string' && DUMP_PHOTO.test(body.photo_path) && body.photo_path.startsWith(`${userId}/`) ? body.photo_path : null;
    const livePhoto = !!photoPath && body.live_photo === true;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const inputType = body.input_type === 'voice' ? 'voice' : 'text';
    if (!text) return res.status(400).json({ error: 'empty dump' });
    if (text.length > MAX_CHARS) return res.status(413).json({ error: 'dump too long' });

    const db = admin();
    const rules = loadRules();
    const limits = loadDailies();
    const now = new Date();
    const tz = tzOffset(body.tz_offset_min);
    const today = localDay(now, tz);
    const gps = readGps(body.gps);

    const recent = must(
      await db
        .from('ssx_dumps')
        .select('raw_text, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(rules.agent?.context_dumps ?? 20),
      'recent dumps',
    ) as RecentDump[];

    const dump = must(
      await db
        .from('ssx_dumps')
        .insert({
          user_id: userId,
          raw_text: text,
          input_type: inputType,
          media_path: photoPath,
          client_meta: { tz_offset_min: tz, ...(gps ? { gps } : {}), ...(photoPath ? { live_photo: livePhoto } : {}) },
        })
        .select('id')
        .single(),
      'insert dump',
    ) as { id: string };

    let offer: { kind: 'object'; dump_id: string; cost: number } | null = null;
    const reply = async (receipt: ReceiptInput | ReturnType<typeof buildReceipt>, awarded: number) => {
      const lines = Array.isArray(receipt) ? receipt : buildReceipt(receipt);
      return res.status(200).json({
        dump_id: dump.id,
        receipt: lines,
        ...(offer ? { offer } : {}),
        cubes_awarded: awarded,
        wallet: await walletTotal(userId),
        ...(await levelFields(userId, awarded, lines)),
      });
    };

    // 1. pre-check: spam gets no agent call, no response, no reward
    const spam = preCheck(text, recent, now, rules);
    if (spam) {
      must(
        await db.from('ssx_dump_parts').insert({
          dump_id: dump.id,
          user_id: userId,
          label: 'spam',
          content: text,
          signals: { precheck: spam },
          agent_version: 'precheck',
        }),
        'insert spam part',
      );
      return reply({ parts: [{ label: 'spam', content: text }], cubes: 0 }, 0);
    }

    await ensureDailies(db, userId, limits).catch((err) => fail('seeding dailies', err));
    const [memoryRows, openRows, profile] = await Promise.all([
      loadMemory(db, userId),
      loadOpenMissions(db, userId),
      db.from('ssx_profiles').select('*').eq('user_id', userId).maybeSingle(),
    ]);
    const memory = memoryRows.map((m) => ({ block: m.block, title: m.title, body: m.body }));
    const prev = readLocation((profile.data as { location?: unknown } | null)?.location);

    // 2. sorter
    let sorted: Sorted | null = null;
    try {
      sorted = await sortDump(text, {
        today,
        recent: recent.map((d) => ({ text: clean(d.raw_text, 600), at: d.created_at })),
        memory,
        openMissions: openRows.map((m) => ({ title: m.title, kind: m.kind })),
        photoUrl: photoPath ? await signedUrl(photoPath) : null,
      });
    } catch (err) {
      console.error('[dump] sorter failed, base reward only:', err instanceof Error ? err.message : 'unknown');
    }
    const parts = sorted?.parts ?? [fallbackPart(text)];
    must(await db.from('ssx_dump_parts').insert(partRows(parts, dump.id, userId, sorted ? sorterModel() : 'fallback')), 'insert parts');

    // risk: drop the game. No agents, no response, nothing stored as a game event.
    if (hasRisk(parts)) return reply({ risk: true, parts: [], cubes: 0 }, 0);

    const real = realParts(parts).length > 0;
    const route = new Set<RouteAgent>(real ? (sorted?.route ?? []).map((r) => r.agent) : []);
    // every real input updates memory (AGENT.md, PRODUCT.md), so the plan always names it
    if (real && sorted) route.add('memory');
    const place = route.has('locator') ? plainLine(sorted?.place, 200) : null;
    const runLocator = real && (!!place || (!!gps && !cityNear(prev, gps)));

    // 3. agents, in parallel
    const [memOut, misOut, locOut] = await Promise.allSettled([
      route.has('memory') ? runMemoryAgent({ today, rows: memoryRows, text }) : Promise.resolve(null),
      route.has('missions') ? runMissionsAgent({ today, memory, rows: openRows, text }) : Promise.resolve(null),
      runLocator ? locate({ place, gps }) : Promise.resolve(null),
    ]);

    const results: Record<string, unknown> = {};
    const receipt: ReceiptInput = {
      parts: parts.map((p) => ({ label: p.label, content: p.content, command_detail: p.command_detail })),
      cubes: 0,
      missionsCreated: [],
      missionsUpdated: [],
      missionsDone: [],
    };

    if (memOut.status === 'rejected') {
      fail('memory agent', memOut.reason);
      results.memory = 'failed';
    } else if (memOut.value) {
      try {
        const plan = planMemory(memoryRows, memOut.value, [dump.id]);
        await applyMemory(db, userId, plan);
        results.memory = { edits: plan.done, skipped: plan.skipped };
        receipt.memoryEdits = plan.done.length;
      } catch (err) {
        fail('memory apply', err);
        results.memory = 'failed';
      }
    }

    let missionAward = 0;
    let boxes = 0; // 03f: reward boxes from finished main quests
    if (misOut.status === 'rejected') {
      fail('missions agent', misOut.reason);
      results.missions = 'failed';
    } else if (misOut.value) {
      try {
        const plan = planMissions(openRows, misOut.value, { dumpId: dump.id, today, now, limits });
        await applyMissions(db, userId, plan);
        const store = supabaseCheckStore(db, userId, { now, tzOffsetMin: tz, dumpId: dump.id, rulesVersion: rules.rules_version });
        const done: CheckDone[] = [];
        for (const id of plan.done) {
          const r = await checkMission(store, id, today, rules);
          if (r.ok) {
            done.push(...r.done);
            missionAward += r.awarded;
            receipt.capReached ||= r.capped;
          }
        }
        boxes = await dropRewardBoxes(userId, done).catch((err) => (fail('reward boxes', err), 0));
        receipt.missionsCreated = plan.receipt.created;
        receipt.missionsUpdated = plan.receipt.updated.filter((u) => !done.some((d) => d.title === u.title));
        receipt.missionsDone = done;
        receipt.dailiesAdded = plan.receipt.dailies;
        receipt.missionsRetired = plan.receipt.retired;
        receipt.todayUpdated = plan.receipt.today;
        results.missions = { edits: plan.log, done: done.map((d) => `${d.title} +${d.cubes}`), skipped: plan.skipped };
      } catch (err) {
        fail('missions apply', err);
        results.missions = 'failed';
      }
    }

    let location = null;
    if (locOut.status === 'rejected') {
      fail('locator', locOut.reason);
      results.locator = 'failed';
    }
    if (real) {
      location = nextLocation({ prev, gps, located: locOut.status === 'fulfilled' ? locOut.value : null, now });
      if (location) {
        try {
          must(await db.from('ssx_profiles').update({ location }).eq('user_id', userId), 'location');
          results.locator = location;
        } catch (err) {
          fail('location save', err);
          location = null;
        }
      }
    }

    receipt.wishlist = await saveWishlist(db, userId, dump.id, parts);

    // 4. accountant: cubes from signals and the GPS bonus, after mission rewards, under the cap
    const day = await todayEarnings(userId, now, tz);
    const gpsToday = gps
      ? (must(
          await db
            .from('ssx_ledger')
            .select('id')
            .eq('user_id', userId)
            .eq('reason', GPS_REASON)
            .gte('created_at', dayStart(now, tz).toISOString())
            .limit(1),
          'gps today',
        ) as unknown[]).length > 0
      : false;
    const closeRepeat = recent.some((d) => d.raw_text && similarity(d.raw_text, text) >= rules.repeat_similarity_threshold);
    const account = accountDump(
      {
        signals: {
          signals: parts.filter((p) => p.label === 'dump' && p.signals).map((p) => p.signals!),
          planned: realParts(parts).some((p) => p.signals!.plan),
          closeRepeat: closeRepeat || !sorted,
          firstOfDay: day.dumps === 0,
          earningDumpsToday: day.dumps,
          earnedToday: day.earned,
          rareRoll: Math.random(),
        },
        gps: !!gps && !!location,
        gpsPaidToday: gpsToday,
      },
      rules,
    );
    if (account.rows.length) {
      must(
        await db.from('ssx_ledger').insert(
          account.rows.map((r) => ({ ...r, user_id: userId, dump_id: dump.id, rules_version: rules.rules_version })),
        ),
        'insert ledger',
      );
    }
    const gpsCubes = account.rows.find((r) => r.reason === GPS_REASON)?.delta ?? 0;
    receipt.cubes = account.total - gpsCubes;
    receipt.capReached ||= account.capped;
    if (location) receipt.location = { city: location.city, cubes: gpsCubes };

    // 5. save the hidden response and what the sorter decided. Input History (03c) shows the
    // mission lines exactly as the receipt had them.
    const response = real ? plainLine(sorted?.response) : null;
    const lines = buildReceipt(receipt);
    if (boxes) lines.push({ kind: 'note', text: boxes > 1 ? `${boxes} boxes dropped in your room` : 'a box dropped in your room' });
    // 03f: a photo of something the player owns: the overlay offers to add it to their space
    if (photoPath && route.has('visual')) offer = { kind: 'object', dump_id: dump.id, cost: itemPrice() };
    if (results.missions && typeof results.missions === 'object') {
      (results.missions as Record<string, unknown>).lines = lines.filter((l) => l.kind === 'mission').map((l) => l.text);
    }
    try {
      must(
        await db
          .from('ssx_dumps')
          .update({
            response,
            route: sorted
              ? { plan: sorted.route, ran: [...route], place, event: sorted.event, results }
              : { fallback: true },
          })
          .eq('id', dump.id),
        'save response',
      );
    } catch (err) {
      fail('saving the response', err);
    }

    return reply(lines, missionAward + account.total);
  } catch (err) {
    console.error('[dump] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke. your dump was not lost if it was saved.' });
  }
}
