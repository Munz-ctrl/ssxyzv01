import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { longDate } from '../../shared/dates.js';
import { plainLine } from './apply.js';
import { must } from './http.js';
import { playerInput, runAgent } from './llm.js';

// The memory agent (brief 03b): reads the player's memory blocks and one input, returns edits.
// Code checks every edit against the rows it was shown, then writes. Prompt: agent/memory-prompt.md.

export const BLOCKS = ['about', 'current_situation', 'places', 'people', 'work', 'habits', 'possessions', 'other'] as const;
export type Block = (typeof BLOCKS)[number];

const Edit = z.object({
  op: z.enum(['add', 'update', 'merge', 'retire']),
  ref: z.string().nullable(),
  refs: z.array(z.string()).nullable(),
  block: z.enum(BLOCKS).nullable(),
  title: z.string().nullable(),
  body: z.string().nullable(),
});
export const MemoryEdits = z.object({ edits: z.array(Edit) });
export type MemoryEdit = z.infer<typeof Edit>;

export interface MemoryRow {
  id: string;
  block: string;
  title: string;
  body: string;
  source_dump_ids: string[];
  edited_by_player: boolean;
}

export const MEMORY_COLUMNS = 'id, block, title, body, source_dump_ids, edited_by_player';
const MAX_EDITS = 12;
const TITLE_MAX = 80;
const BODY_MAX = 400;

const ref = (i: number) => `e${i + 1}`;

// What the agents see: short refs instead of uuids.
export const memoryContext = (rows: MemoryRow[]) =>
  rows.map((r, i) => ({ ref: ref(i), block: r.block, title: r.title, body: r.body, edited_by_player: r.edited_by_player }));

export async function loadMemory(db: SupabaseClient, userId: string): Promise<MemoryRow[]> {
  return must(
    await db.from('ssx_memory').select(MEMORY_COLUMNS).eq('user_id', userId).order('block').order('updated_at', { ascending: false }).limit(200),
    'memory',
  ) as MemoryRow[];
}

export async function runMemoryAgent(input: { today: string; rows: MemoryRow[]; text: string; tag?: string }) {
  const out = await runAgent(
    'memory',
    MemoryEdits,
    `Context (JSON): today's date and the current memory entries.\n` +
      `<context>\n${JSON.stringify({ today: input.today, today_long: longDate(input.today), memory: memoryContext(input.rows) })}\n</context>\n\n` +
      `${playerInput(input.tag ?? 'dump', input.text)}\n\nReturn JSON only.`,
  );
  return out.edits;
}

export interface MemoryPlan {
  inserts: { block: Block; title: string; body: string; source_dump_ids: string[] }[];
  updates: { id: string; block: Block; title: string; body: string; source_dump_ids: string[] }[];
  deletes: string[];
  done: { op: MemoryEdit['op']; block: string; title: string }[];
  skipped: string[];
}

const text = (s: string | null, max: number) => plainLine(s, max) ?? '';
const isBlock = (b: unknown): b is Block => (BLOCKS as readonly unknown[]).includes(b);

// Turns the agent's edits into writes. Pure, so it can be tested. Edits that point at rows the agent
// was not shown, touch an entry the player wrote, or lack text are skipped, never guessed.
export function planMemory(rows: MemoryRow[], edits: MemoryEdit[], dumpIds: string[]): MemoryPlan {
  const plan: MemoryPlan = { inserts: [], updates: [], deletes: [], done: [], skipped: [] };
  const byRef = new Map(rows.map((r, i) => [ref(i), r]));
  const used = new Set<string>(); // each row is changed at most once per input
  const sources = (...have: string[][]) => [...new Set([...have.flat(), ...dumpIds])].slice(-50);

  for (const e of edits.slice(0, MAX_EDITS)) {
    const title = text(e.title, TITLE_MAX);
    const body = text(e.body, BODY_MAX);
    const skip = (why: string) => plan.skipped.push(`${e.op} ${e.ref ?? e.refs?.join(',') ?? title}: ${why}`);

    if (e.op === 'add') {
      if (!isBlock(e.block) || !title) {
        skip('no block or title');
        continue;
      }
      plan.inserts.push({ block: e.block, title, body, source_dump_ids: sources() });
      plan.done.push({ op: 'add', block: e.block, title });
      continue;
    }

    const targets = (e.op === 'merge' ? (e.refs ?? []) : [e.ref ?? '']).map((r) => byRef.get(r));
    if (!targets.length || targets.some((t) => !t)) {
      skip('unknown ref');
      continue;
    }
    const hit = targets as MemoryRow[];
    if (hit.some((t) => t.edited_by_player)) {
      skip('written by the player');
      continue;
    }
    if (hit.some((t) => used.has(t.id))) {
      skip('already changed');
      continue;
    }

    if (e.op === 'retire') {
      plan.deletes.push(hit[0].id);
      used.add(hit[0].id);
      plan.done.push({ op: 'retire', block: hit[0].block, title: hit[0].title });
      continue;
    }

    if (!title) {
      skip('no title');
      continue;
    }
    if (e.op === 'merge' && hit.length < 2) {
      skip('merge needs two entries');
      continue;
    }
    const [keep, ...rest] = hit;
    const block = isBlock(e.block) ? e.block : isBlock(keep.block) ? keep.block : 'other';
    plan.updates.push({ id: keep.id, block, title, body, source_dump_ids: sources(...hit.map((h) => h.source_dump_ids ?? [])) });
    for (const r of rest) plan.deletes.push(r.id);
    hit.forEach((h) => used.add(h.id));
    plan.done.push({ op: e.op, block, title });
  }
  return plan;
}

export async function applyMemory(db: SupabaseClient, userId: string, plan: MemoryPlan) {
  if (plan.inserts.length) {
    must(await db.from('ssx_memory').insert(plan.inserts.map((r) => ({ ...r, user_id: userId }))), 'memory insert');
  }
  for (const u of plan.updates) {
    const { id, ...fields } = u;
    // edited_by_player = false: a player edit that landed after the agent read the row wins
    must(
      await db.from('ssx_memory').update(fields).eq('id', id).eq('user_id', userId).eq('edited_by_player', false),
      'memory update',
    );
  }
  if (plan.deletes.length) {
    must(
      await db.from('ssx_memory').delete().in('id', plan.deletes).eq('user_id', userId).eq('edited_by_player', false),
      'memory retire',
    );
  }
}
