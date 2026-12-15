import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { futureOnly, longDate } from '../../shared/dates.js';
import type { MissionRow } from './accountant.js';
import { plainLine } from './apply.js';
import { MISSION_COLUMNS } from './checks.js';
import { must } from './http.js';
import { playerInput, runAgent } from './llm.js';
import { TIERS, type Dailies, type Tier } from './rules.js';

// The missions agent (brief 03b): reads memory, every open mission and one input, returns edits.
// Code checks each edit against the missions it was shown and the limits in config/dailies.json,
// then writes. `done` edits go through checkMission, which pays. Prompt: agent/missions-prompt.md.

const Item = z.object({ title: z.string(), tier: z.enum(TIERS) });
const Edit = z.object({
  op: z.enum(['create_main', 'add_sub', 'reorder_subs', 'note', 'done', 'add_daily', 'retire', 'set_today', 'set_tier']),
  ref: z.string().nullable(),
  refs: z.array(z.string()).nullable(),
  title: z.string().nullable(),
  text: z.string().nullable(),
  tier: z.enum(TIERS).nullable(),
  due_date: z.string().nullable(),
  subs: z.array(Item).nullable(),
  items: z.array(Item.extend({ ref: z.string().nullable() })).nullable(),
});
export const MissionEdits = z.object({ edits: z.array(Edit) });
export type MissionEdit = z.infer<typeof Edit>;

export interface MissionNote {
  text: string;
  at: string;
  dump_id: string | null;
}

export async function loadOpenMissions(db: SupabaseClient, userId: string): Promise<MissionRow[]> {
  return must(
    await db
      .from('ssx_missions')
      .select(MISSION_COLUMNS)
      .eq('user_id', userId)
      .eq('status', 'open')
      .order('sort')
      .order('created_at')
      .limit(200),
    'open missions',
  ) as MissionRow[];
}

const ref = (i: number) => `m${i + 1}`;
const notesOf = (m: MissionRow): MissionNote[] => (Array.isArray(m.notes) ? (m.notes as MissionNote[]) : []);

// What the agent sees: mains with their subs nested, then Today, then dailies. Short refs, no uuids.
export function missionsContext(rows: MissionRow[]) {
  const refOf = new Map(rows.map((m, i) => [m.id, ref(i)]));
  const r = (m: MissionRow) => refOf.get(m.id)!;
  const subsOf = (id: string) => rows.filter((s) => s.kind === 'sub' && s.parent_id === id).sort((a, b) => a.sort - b.sort);
  const mains = rows.filter((m) => m.kind === 'main');
  return {
    mains: mains.map((m) => ({
      ref: r(m),
      title: m.title,
      tier: m.tier,
      notes: notesOf(m).slice(-6).map((n) => n.text),
      subs: subsOf(m.id).map((s) => ({ ref: r(s), title: s.title, tier: s.tier, notes: notesOf(s).slice(-3).map((n) => n.text) })),
    })),
    // subs whose main is closed or missing still show, so they can be finished or retired
    loose_subs: rows.filter((s) => s.kind === 'sub' && !mains.some((m) => m.id === s.parent_id)).map((s) => ({ ref: r(s), title: s.title, tier: s.tier })),
    today: rows.filter((m) => m.kind === 'today').map((m) => ({ ref: r(m), title: m.title, serves: m.parent_id ? refOf.get(m.parent_id) ?? null : null })),
    dailies: rows.filter((m) => m.kind === 'daily').map((m) => ({ ref: r(m), title: m.title, universal: m.universal })),
  };
}

export async function runMissionsAgent(input: {
  today: string;
  memory: { block: string; title: string; body: string }[];
  rows: MissionRow[];
  text: string;
}) {
  const out = await runAgent(
    'missions',
    MissionEdits,
    `Context (JSON): today's date, what the app remembers about the player, and their open missions.\n` +
      `<context>\n${JSON.stringify({ today: input.today, today_long: longDate(input.today), memory: input.memory, open_missions: missionsContext(input.rows) })}\n</context>\n\n` +
      `${playerInput('dump', input.text)}\n\nReturn JSON only.`,
  );
  return out.edits;
}

export interface MissionInsert {
  id: string;
  kind: MissionRow['kind'];
  title: string;
  tier: Tier;
  parent_id: string | null;
  sort: number;
  due_date: string | null;
  next_steps: string[];
  source_dump_id: string | null;
}

export interface MissionPlan {
  inserts: MissionInsert[];
  sorts: { id: string; sort: number }[];
  tiers: { id: string; tier: Tier }[];
  notes: { id: string; notes: MissionNote[] }[];
  drops: string[];
  done: string[];
  receipt: {
    created: { title: string; steps: number }[];
    updated: { title: string }[];
    dailies: { title: string }[];
    retired: { title: string }[];
    today: number;
  };
  log: string[];
  skipped: string[];
}

const MAX_EDITS = 16;
const TITLE_MAX = 90;
const NOTE_MAX = 240;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clip = (s: string | null | undefined, max: number) => plainLine(s, max) ?? '';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Turns the agent's edits into writes. Pure, so it can be tested. Anything that points at a
// mission the agent was not shown, breaks a limit, or touches a universal warm-up is skipped.
export function planMissions(
  rows: MissionRow[],
  edits: MissionEdit[],
  o: { dumpId: string | null; today: string; now: Date; limits: Dailies },
): MissionPlan {
  const plan: MissionPlan = {
    inserts: [],
    sorts: [],
    tiers: [],
    notes: [],
    drops: [],
    done: [],
    receipt: { created: [], updated: [], dailies: [], retired: [], today: 0 },
    log: [],
    skipped: [],
  };
  const byRef = new Map(rows.map((m, i) => [ref(i), m]));
  const gone = new Set<string>(); // finished or retired in this plan
  const notes = new Map<string, MissionNote[]>();
  const touched = (m: MissionRow) => {
    const main = m.kind === 'sub' && m.parent_id ? rows.find((r) => r.id === m.parent_id) ?? m : m;
    if (!plan.receipt.updated.some((u) => u.title === main.title) && !plan.receipt.created.some((c) => c.title === main.title)) {
      plan.receipt.updated.push({ title: main.title });
    }
  };
  const subsOf = (id: string) => [
    ...rows.filter((s) => s.kind === 'sub' && s.parent_id === id && !gone.has(s.id)),
    ...plan.inserts.filter((s) => s.kind === 'sub' && s.parent_id === id),
  ];
  const customDailies = () =>
    rows.filter((m) => m.kind === 'daily' && !m.universal && !gone.has(m.id)).length +
    plan.inserts.filter((m) => m.kind === 'daily').length;
  const insert = (m: Omit<MissionInsert, 'id' | 'source_dump_id'>) => {
    const row = { ...m, id: randomUUID(), source_dump_id: o.dumpId };
    plan.inserts.push(row);
    return row;
  };

  for (const e of edits.slice(0, MAX_EDITS)) {
    const title = clip(e.title, TITLE_MAX);
    const target = e.ref ? byRef.get(e.ref) : undefined;
    const skip = (why: string) => plan.skipped.push(`${e.op} ${e.ref ?? title}: ${why}`);
    const needTarget = ['add_sub', 'reorder_subs', 'note', 'done', 'retire', 'set_tier'].includes(e.op);
    if (needTarget && (!target || gone.has(target.id))) {
      skip('unknown ref');
      continue;
    }

    switch (e.op) {
      case 'create_main': {
        if (!title) {
          skip('no title');
          break;
        }
        if (rows.some((m) => m.kind === 'main' && same(m.title, title)) || plan.inserts.some((m) => m.kind === 'main' && same(m.title, title))) {
          skip('duplicate main');
          break;
        }
        const subs = (e.subs ?? []).map((s) => ({ title: clip(s.title, TITLE_MAX), tier: s.tier })).filter((s) => s.title).slice(0, 5);
        const main = insert({
          kind: 'main',
          title,
          tier: e.tier ?? 'medium',
          parent_id: null,
          sort: rows.filter((m) => m.kind === 'main').length + plan.inserts.filter((m) => m.kind === 'main').length,
          // a deadline is never in the past (03y3: "in 6 weeks" once came back a year early)
          due_date: e.due_date && DATE.test(e.due_date) ? futureOnly(e.due_date, o.today) : null,
          next_steps: subs.map((s) => s.title),
        });
        subs.forEach((s, i) => insert({ kind: 'sub', title: s.title, tier: s.tier, parent_id: main.id, sort: i, due_date: null, next_steps: [] }));
        plan.receipt.created.push({ title, steps: subs.length });
        plan.log.push(`create main "${title}" (${main.tier}) with ${subs.length} subs`);
        break;
      }
      case 'add_sub': {
        const main = target!;
        if (main.kind !== 'main' || !title) {
          skip(main.kind !== 'main' ? 'not a main' : 'no title');
          break;
        }
        const subs = subsOf(main.id);
        if (subs.some((s) => same(s.title, title))) {
          skip('duplicate sub');
          break;
        }
        insert({
          kind: 'sub',
          title,
          tier: e.tier ?? 'small',
          parent_id: main.id,
          sort: Math.max(-1, ...subs.map((s) => s.sort)) + 1,
          due_date: null,
          next_steps: [],
        });
        touched(main);
        plan.log.push(`add sub "${title}" to "${main.title}"`);
        break;
      }
      case 'reorder_subs': {
        const main = target!;
        const subs = rows.filter((s) => s.kind === 'sub' && s.parent_id === main.id && !gone.has(s.id));
        const order = (e.refs ?? []).map((r) => byRef.get(r)).filter((s): s is MissionRow => !!s && subs.includes(s));
        if (main.kind !== 'main' || !order.length) {
          skip('nothing to reorder');
          break;
        }
        const full = [...new Set([...order, ...subs.sort((a, b) => a.sort - b.sort)])];
        full.forEach((s, i) => {
          if (s.sort !== i) plan.sorts.push({ id: s.id, sort: i });
        });
        touched(main);
        plan.log.push(`reorder subs of "${main.title}"`);
        break;
      }
      case 'note': {
        const m = target!;
        const text = clip(e.text, NOTE_MAX);
        if (!text) {
          skip('no text');
          break;
        }
        const list = notes.get(m.id) ?? notesOf(m);
        list.push({ text, at: o.now.toISOString(), dump_id: o.dumpId });
        notes.set(m.id, list.slice(-o.limits.notes_per_mission_max));
        touched(m);
        plan.log.push(`note on "${m.title}": ${text}`);
        break;
      }
      case 'done': {
        const m = target!;
        if (plan.done.includes(m.id)) break;
        plan.done.push(m.id);
        if (m.kind !== 'daily') gone.add(m.id);
        plan.log.push(`done "${m.title}"`);
        break;
      }
      case 'add_daily': {
        if (!title) {
          skip('no title');
          break;
        }
        if (rows.some((m) => m.kind === 'daily' && same(m.title, title)) || plan.inserts.some((m) => m.kind === 'daily' && same(m.title, title))) {
          skip('duplicate daily');
          break;
        }
        if (customDailies() >= o.limits.custom_max) {
          skip(`already ${o.limits.custom_max} custom dailies`);
          break;
        }
        const tier = e.tier === 'tiny' || e.tier === 'small' ? e.tier : 'tiny';
        insert({ kind: 'daily', title, tier, parent_id: null, sort: 100 + customDailies(), due_date: null, next_steps: [] });
        plan.receipt.dailies.push({ title });
        plan.log.push(`add daily "${title}"`);
        break;
      }
      case 'retire': {
        const m = target!;
        if (m.universal) {
          skip('universal warm-up');
          break;
        }
        plan.drops.push(m.id);
        gone.add(m.id);
        if (m.kind === 'main') {
          for (const s of rows.filter((s) => s.parent_id === m.id && !gone.has(s.id))) {
            plan.drops.push(s.id);
            gone.add(s.id);
          }
        }
        if (m.kind !== 'today') plan.receipt.retired.push({ title: m.title });
        plan.log.push(`retire "${m.title}"`);
        break;
      }
      case 'set_tier': {
        // only missions without a size yet: added by the player (03c) or made before tiers
        const m = target!;
        if (m.tier || !e.tier || m.kind === 'daily' || plan.tiers.some((t) => t.id === m.id)) {
          skip(m.tier ? 'already sized' : 'no tier');
          break;
        }
        plan.tiers.push({ id: m.id, tier: e.tier });
        plan.log.push(`size "${m.title}" ${e.tier}`);
        break;
      }
      case 'set_today': {
        const items = (e.items ?? [])
          .map((it) => ({ title: clip(it.title, TITLE_MAX), tier: it.tier, serves: it.ref ? byRef.get(it.ref) : undefined }))
          .filter((it) => it.title)
          .slice(0, o.limits.today_max);
        const old = rows.filter((m) => m.kind === 'today' && !gone.has(m.id));
        for (const m of old) {
          if (items.some((it) => same(it.title, m.title))) continue;
          plan.drops.push(m.id);
          gone.add(m.id);
        }
        items.forEach((it, i) => {
          if (old.some((m) => same(m.title, it.title))) return;
          const parent = it.serves?.kind === 'main' ? it.serves.id : it.serves?.kind === 'sub' ? it.serves.parent_id : null;
          insert({ kind: 'today', title: it.title, tier: it.tier, parent_id: parent, sort: i, due_date: o.today, next_steps: [] });
        });
        plan.receipt.today = items.length;
        plan.log.push(`today: ${items.map((it) => it.title).join(' / ') || 'cleared'}`);
        break;
      }
    }
  }

  for (const [id, list] of notes) if (!gone.has(id) || plan.done.includes(id)) plan.notes.push({ id, notes: list });
  return plan;
}

export async function applyMissions(db: SupabaseClient, userId: string, plan: MissionPlan) {
  if (plan.inserts.length) {
    // mains first, so subs and today items can point at them
    const order = [...plan.inserts].sort((a, b) => Number(a.kind !== 'main') - Number(b.kind !== 'main'));
    must(await db.from('ssx_missions').insert(order.map((m) => ({ ...m, user_id: userId, status: 'open' }))), 'mission insert');
  }
  for (const t of plan.tiers) {
    must(await db.from('ssx_missions').update({ tier: t.tier }).eq('id', t.id).eq('user_id', userId).is('tier', null), 'mission tier');
  }
  for (const s of plan.sorts) {
    must(await db.from('ssx_missions').update({ sort: s.sort }).eq('id', s.id).eq('user_id', userId), 'mission sort');
  }
  for (const n of plan.notes) {
    must(await db.from('ssx_missions').update({ notes: n.notes }).eq('id', n.id).eq('user_id', userId), 'mission notes');
  }
  if (plan.drops.length) {
    must(
      await db.from('ssx_missions').update({ status: 'dropped' }).in('id', plan.drops).eq('user_id', userId).eq('status', 'open'),
      'mission retire',
    );
  }
}

// Universal warm-ups from config/dailies.json, once per player. The unique index makes a race harmless.
export async function ensureDailies(db: SupabaseClient, userId: string, limits: Dailies) {
  const have = must(
    await db.from('ssx_missions').select('title').eq('user_id', userId).eq('universal', true),
    'universal dailies',
  ) as { title: string }[];
  const missing = limits.universal.filter((t) => !have.some((h) => same(h.title, t)));
  if (!missing.length) return 0;
  const { error } = await db.from('ssx_missions').insert(
    missing.map((title, i) => ({
      user_id: userId,
      title,
      kind: 'daily',
      universal: true,
      tier: 'tiny',
      sort: limits.universal.indexOf(title) >= 0 ? limits.universal.indexOf(title) : i,
      status: 'open',
    })),
  );
  if (error && error.code !== '23505') throw new Error(`seed dailies: ${error.message}`);
  return missing.length;
}
