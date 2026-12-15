import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { eventDate } from '../shared/dates.js';
import { buildReceipt, COMMAND_LABELS, dayStart, localDay, type ReceiptInput, type ReceiptLine } from '../shared/receipt.js';
import { accountDump, GPS_REASON } from './_lib/accountant.js';
import { clean, fallbackPart, hasRisk, MAX_CHARS, partRows, plainLine, realParts, saveWishlist } from './_lib/apply.js';
import { checkMission, supabaseCheckStore, type CheckDone } from './_lib/checks.js';
import { admin, levelFields, must, requireUser, todayEarnings, tzOffset, walletTotal } from './_lib/http.js';
import { signedUrl, ToolError, uploadSlot } from './_lib/jobs.js';
import { traceStore, type AgentCall } from './_lib/llm.js';
import { cityNear, locate, nextLocation, readGps, readLocation, type Gps } from './_lib/locator.js';
import { applyMemory, loadMemory, planMemory, runMemoryAgent } from './_lib/memory.js';
import { applyMissions, ensureDailies, loadOpenMissions, planMissions, runMissionsAgent } from './_lib/missions.js';
import { loadDailies, loadRules, preCheck, similarity, type RecentDump } from './_lib/rules.js';
import { sortDump, sorterModel, type RouteAgent, type Sorted } from './_lib/sorter.js';
import { dropRewardBoxes, itemPrice } from './_lib/tools/makeObject.js';

const DUMP_PHOTO = /^[0-9a-f-]{36}\/dump-photos\/[0-9a-f-]{36}\.jpg$/i;
const DUMP_ID = /^[\w-]{1,64}$/; // a uuid in the database; loose so the tests can use short ids

// POST /api/dump (agent v2, brief 03b):
// pre-check -> sorter (signals, route, place, event, response) -> the named agents in parallel
// (memory, missions, locator) -> accountant (code) -> receipt.
// 03y3: no silent failures. Every agent call is tried twice (llm.ts). An input the sorter could not
// read, or an agent that still failed, is saved with route.failed; the receipt says so and Input
// History offers [ try again ] ({ action: 'retry', dump_id }), which runs what failed again. Every
// call's model, time and tokens go in route.trace for the admin dev trace. The short response is
// returned with the receipt and shown in the input box.

const fail = (what: string, err: unknown) =>
  console.error(`[dump] ${what} failed, skipped:`, err instanceof Error ? err.message : 'unknown');

export const NOT_READ = 'saved, but not read yet. try again from input history.';

interface DumpRow {
  id: string;
  raw_text: string;
  media_path: string | null;
  client_meta: { tz_offset_min?: number; gps?: unknown; live_photo?: boolean } | null;
  created_at: string;
  route?: Record<string, unknown> | null;
}

// What runs on a retry: everything when the sorter failed, else only the agents that failed.
type Retry = { agents: Set<string> | 'all' } | null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    // 03f: a photo goes up first, into a one-time slot, then comes with the text
    if (body.action === 'photo') return res.status(200).json(await uploadSlot(`${userId}/dump-photos/${randomUUID()}.jpg`));
    if (body.action === 'retry') return await retry(res, userId, body.dump_id, tzOffset(body.tz_offset_min));

    const photoPath = typeof body.photo_path === 'string' && DUMP_PHOTO.test(body.photo_path) && body.photo_path.startsWith(`${userId}/`) ? body.photo_path : null;
    const livePhoto = !!photoPath && body.live_photo === true;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const inputType = body.input_type === 'voice' ? 'voice' : 'text';
    if (!text) return res.status(400).json({ error: 'empty dump' });
    if (text.length > MAX_CHARS) return res.status(413).json({ error: 'dump too long' });

    const db = admin();
    const tz = tzOffset(body.tz_offset_min);
    const gps = readGps(body.gps);
    const recent = await recentDumps(userId, null);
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
        .select('id, raw_text, media_path, client_meta, created_at')
        .single(),
      'insert dump',
    ) as DumpRow;

    const out = await traced(() => processDump({ userId, dump, tz, gps, recent, retry: null }));
    return res.status(200).json(out);
  } catch (err) {
    if (err instanceof ToolError) return res.status(err.status).json({ error: err.message });
    console.error('[dump] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke. your dump was not lost if it was saved.' });
  }
}

// Runs `work` with a fresh trace; the trace is read back by processDump through the store.
function traced<T>(work: () => Promise<T>): Promise<T> {
  return traceStore.run([], work);
}

async function recentDumps(userId: string, before: string | null): Promise<RecentDump[]> {
  let q = admin().from('ssx_dumps').select('raw_text, created_at').eq('user_id', userId);
  if (before) q = q.lt('created_at', before);
  return must(await q.order('created_at', { ascending: false }).limit(loadRules().agent?.context_dumps ?? 20), 'recent dumps') as RecentDump[];
}

// [ try again ] on an input that was saved but not read.
async function retry(res: VercelResponse, userId: string, dumpId: unknown, tz: number) {
  if (typeof dumpId !== 'string' || !DUMP_ID.test(dumpId)) return res.status(400).json({ error: 'bad input id' });
  const dump = must(
    await admin().from('ssx_dumps').select('id, raw_text, media_path, client_meta, created_at, route').eq('id', dumpId).eq('user_id', userId).maybeSingle(),
    'dump',
  ) as DumpRow | null;
  if (!dump) return res.status(404).json({ error: 'no such input' });
  const route = dump.route ?? {};
  const failed = Array.isArray(route.failed) ? (route.failed as string[]) : route.fallback ? ['sorter'] : [];
  if (!failed.length) return res.status(400).json({ error: 'this one was read already' });
  const again: Retry = { agents: failed.includes('sorter') ? 'all' : new Set(failed) };
  const out = await traced(() =>
    processDump({ userId, dump, tz: dump.client_meta?.tz_offset_min ?? tz, gps: readGps(dump.client_meta?.gps), recent: [], retry: again }),
  );
  return res.status(200).json(out);
}

async function processDump(o: { userId: string; dump: DumpRow; tz: number; gps: Gps | null; recent: RecentDump[]; retry: Retry }) {
  const { userId, dump, tz, gps } = o;
  const db = admin();
  const rules = loadRules();
  const limits = loadDailies();
  const now = new Date();
  const started = Date.now();
  const text = dump.raw_text;
  const photoPath = dump.media_path;
  const today = localDay(now, tz);
  // the agents read dates from the day it was said (a retry may run days later)
  const inputDay = localDay(new Date(dump.created_at), tz);
  const recent = o.retry ? await recentDumps(userId, dump.created_at) : o.recent;
  const runs = (agent: string) => !o.retry || o.retry.agents === 'all' || o.retry.agents.has(agent);
  const before = (o.retry && o.retry.agents !== 'all' ? ((dump.route?.results as Record<string, unknown>) ?? {}) : {}) as Record<string, unknown>;

  let offer: { kind: 'object'; dump_id: string; cost: number } | null = null;
  const reply = async (lines: ReceiptLine[], awarded: number, response: string | null) => ({
    dump_id: dump.id,
    receipt: lines,
    ...(response ? { response } : {}),
    ...(offer ? { offer } : {}),
    cubes_awarded: awarded,
    wallet: await walletTotal(userId),
    ...(await levelFields(userId, awarded, lines)),
  });

  // 1. pre-check: spam gets no agent call, no response, no reward (new inputs only)
  if (!o.retry) {
    const spam = preCheck(text, recent, now, rules);
    if (spam) {
      must(
        await db.from('ssx_dump_parts').insert({ dump_id: dump.id, user_id: userId, label: 'spam', content: text, signals: { precheck: spam }, agent_version: 'precheck' }),
        'insert spam part',
      );
      return reply(buildReceipt({ parts: [{ label: 'spam', content: text }], cubes: 0 }), 0, null);
    }
  }

  await ensureDailies(db, userId, limits).catch((err) => fail('seeding dailies', err));
  const [memoryRows, openRows, profile] = await Promise.all([
    loadMemory(db, userId),
    loadOpenMissions(db, userId),
    db.from('ssx_profiles').select('*').eq('user_id', userId).maybeSingle(),
  ]);
  const memory = memoryRows.map((m) => ({ block: m.block, title: m.title, body: m.body }));
  const prev = readLocation((profile.data as { location?: unknown } | null)?.location);
  const failed: string[] = [];

  // 2. sorter (a retry of an agent reuses the plan the sorter made the first time)
  let sorted: Sorted | null = null;
  if (runs('sorter')) {
    try {
      sorted = await sortDump(text, {
        today: inputDay,
        recent: recent.map((d) => ({ text: clean(d.raw_text, 600), at: d.created_at })),
        memory,
        openMissions: openRows.map((m) => ({ title: m.title, kind: m.kind })),
        photoUrl: photoPath ? await signedUrl(photoPath) : null,
      });
    } catch (err) {
      fail('sorter (twice)', err);
      failed.push('sorter');
    }
  } else {
    sorted = (dump.route?.sorted as Sorted | undefined) ?? null;
  }
  if (sorted?.event) sorted.event.date = eventDate(sorted.event.date, sorted.event.when_text, inputDay);

  const parts = sorted?.parts ?? [fallbackPart(text)];
  if (runs('sorter')) {
    // a retry replaces the fallback part the failed read left
    if (o.retry) must(await db.from('ssx_dump_parts').delete().eq('dump_id', dump.id).eq('user_id', userId), 'clear parts');
    must(await db.from('ssx_dump_parts').insert(partRows(parts, dump.id, userId, sorted ? sorterModel() : 'fallback')), 'insert parts');
  }

  // risk: drop the game. No agents, no response, nothing stored as a game event.
  if (hasRisk(parts)) {
    await saveRoute(dump.id, { risk: true, trace: trace(started) });
    return reply(buildReceipt({ risk: true, parts: [], cubes: 0 }), 0, null);
  }

  const real = realParts(parts).length > 0;
  const route = new Set<RouteAgent>(real && sorted ? sorted.route.map((r) => r.agent) : []);
  // every real input updates memory (AGENT.md, PRODUCT.md), so the plan always names it
  if (real && sorted) route.add('memory');
  const place = route.has('locator') ? plainLine(sorted?.place, 200) : null;
  const runLocator = runs('locator') && real && (!!place || (!!gps && !cityNear(prev, gps)));

  // 3. agents, in parallel
  const [memOut, misOut, locOut] = await Promise.allSettled([
    route.has('memory') && runs('memory') ? runMemoryAgent({ today: inputDay, rows: memoryRows, text }) : Promise.resolve(null),
    route.has('missions') && runs('missions') ? runMissionsAgent({ today: inputDay, memory, rows: openRows, text }) : Promise.resolve(null),
    runLocator ? locate({ place, gps }) : Promise.resolve(null),
  ]);

  const results: Record<string, unknown> = { ...before };
  const receipt: ReceiptInput = {
    parts: parts.map((p) => ({ label: p.label, content: p.content, command_detail: p.command_detail })),
    cubes: 0,
    missionsCreated: [],
    missionsUpdated: [],
    missionsDone: [],
  };

  if (memOut.status === 'rejected') {
    fail('memory agent (twice)', memOut.reason);
    results.memory = 'failed';
    failed.push('memory');
  } else if (memOut.value) {
    try {
      const plan = planMemory(memoryRows, memOut.value, [dump.id]);
      await applyMemory(db, userId, plan);
      results.memory = { edits: plan.done, skipped: plan.skipped };
      receipt.memoryEdits = plan.done.length;
    } catch (err) {
      fail('memory apply', err);
      results.memory = 'failed';
      failed.push('memory');
    }
  }

  let missionAward = 0;
  let boxes = 0; // 03f: reward boxes from finished main quests
  if (misOut.status === 'rejected') {
    fail('missions agent (twice)', misOut.reason);
    results.missions = 'failed';
    failed.push('missions');
  } else if (misOut.value) {
    try {
      const plan = planMissions(openRows, misOut.value, { dumpId: dump.id, today: inputDay, now, limits });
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
      failed.push('missions');
    }
  }

  let location = null;
  if (locOut.status === 'rejected') {
    fail('locator (twice)', locOut.reason);
    results.locator = 'failed';
    failed.push('locator');
  }
  if (real && runs('locator')) {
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
    // 03x: the quiet location log, one row each time a place is resolved (the map backend)
    if (location) await logLocation(userId, dump.id, location);
  }

  if (runs('sorter')) receipt.wishlist = await saveWishlist(db, userId, dump.id, parts);

  // 4. accountant: cubes from signals and the GPS bonus, after mission rewards, under the cap.
  // A retry never pays the input twice.
  let inputCubes = 0;
  let gpsCubes = 0;
  if (!o.retry) {
    const day = await todayEarnings(userId, now, tz);
    const gpsToday = gps
      ? (must(
          await db.from('ssx_ledger').select('id').eq('user_id', userId).eq('reason', GPS_REASON).gte('created_at', dayStart(now, tz).toISOString()).limit(1),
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
      must(await db.from('ssx_ledger').insert(account.rows.map((r) => ({ ...r, user_id: userId, dump_id: dump.id, rules_version: rules.rules_version }))), 'insert ledger');
    }
    gpsCubes = account.rows.find((r) => r.reason === GPS_REASON)?.delta ?? 0;
    inputCubes = account.total;
    receipt.capReached ||= account.capped;
  }
  receipt.cubes = inputCubes - gpsCubes;
  if (location) receipt.location = { city: location.city, cubes: gpsCubes };

  // 5. the response and what was decided. Never a blank: a command or an input the sorter had no
  // line for still gets one (03y3).
  const response = sorted ? plainLine(sorted.response) || fallbackResponse(parts) : null;
  const lines = buildReceipt(receipt);
  if (boxes) lines.push({ kind: 'note', text: boxes > 1 ? `${boxes} boxes dropped in your room` : 'a box dropped in your room' });
  if (failed.length) lines.push({ kind: 'note', text: NOT_READ });
  // 03f: a photo of something the player owns: the overlay offers to add it to their space
  if (photoPath && route.has('visual')) offer = { kind: 'object', dump_id: dump.id, cost: itemPrice() };
  if (results.missions && typeof results.missions === 'object') {
    (results.missions as Record<string, unknown>).lines = lines.filter((l) => l.kind === 'mission').map((l) => l.text);
  }
  const retried = o.retry ? ((dump.route?.retries as number | undefined) ?? 0) + 1 : undefined;
  await saveRoute(
    dump.id,
    sorted
      ? {
          plan: sorted.route,
          ran: [...route],
          place,
          event: sorted.event,
          results,
          sorted, // kept so a retry of one agent can reuse the plan
          ...(failed.length ? { failed } : {}),
          ...(retried ? { retries: retried } : {}),
          trace: trace(started),
        }
      : { fallback: true, failed, ...(retried ? { retries: retried } : {}), trace: trace(started) },
    response,
  );

  return reply(lines, missionAward + inputCubes, response);
}

// The calls this input made, for the admin trace.
function trace(started: number): { ms: number; calls: AgentCall[] } {
  return { ms: Date.now() - started, calls: traceStore.getStore() ?? [] };
}

async function logLocation(userId: string, dumpId: string, l: { lat: number | null; lng: number | null; city: string | null; source: 'text' | 'gps'; at: string }) {
  const { error } = await admin().from('ssx_location_log').insert({ user_id: userId, dump_id: dumpId, lat: l.lat, lng: l.lng, city: l.city, source: l.source, at: l.at });
  // before the 03x migration the table is missing: the profile line still updates
  if (error && error.code !== '42P01' && error.code !== 'PGRST205') fail('location log', error);
}

async function saveRoute(dumpId: string, route: Record<string, unknown>, response?: string | null) {
  try {
    must(await admin().from('ssx_dumps').update({ route, ...(response !== undefined ? { response } : {}) }).eq('id', dumpId), 'save response');
  } catch (err) {
    fail('saving the response', err);
  }
}

// A line for an input the sorter gave no response to: commands say what happens to them.
export function fallbackResponse(parts: { label: string }[]): string {
  if (parts.some((p) => p.label === 'space_edit')) return 'to add it now: hold the room, tap a floor tile, then [ + add object ].';
  if (parts.some((p) => COMMAND_LABELS.includes(p.label as never))) return 'saved for later.';
  if (parts.some((p) => p.label === 'wishlist')) return 'on your wishlist.';
  return 'noted.';
}
