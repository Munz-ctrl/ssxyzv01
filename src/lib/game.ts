import { cleanTitle, moveSorts } from '../../shared/missions';
import type { Game, MemoryEntry, Mission, MissionEdit } from './data';

// Patching the game in place of reloading it (brief 03p). Pure, so it can be tested.

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

// `next`, but every piece equal to the one in `prev` is `prev`'s own object, so React (and memo)
// skip what did not change. Arrays of rows are matched by id.
export function reuse<T>(prev: T, next: T): T {
  if (same(prev, next)) return prev;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const byId = new Map<unknown, unknown>();
    for (const p of prev) if (p && typeof p === 'object' && 'id' in p) byId.set((p as { id: unknown }).id, p);
    return next.map((n) => {
      const p = n && typeof n === 'object' && 'id' in n ? byId.get((n as { id: unknown }).id) : undefined;
      return p !== undefined && same(p, n) ? p : n;
    }) as T;
  }
  return next;
}

// A reloaded part laid over the game: unchanged keys keep their objects; if nothing changed the
// game itself stays the same object.
export function mergeGame(g: Game, patch: Partial<Game>): Game {
  let changed = false;
  const out = { ...g } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    const kept = reuse(out[k], v);
    if (kept !== out[k]) {
      out[k] = kept;
      changed = true;
    }
  }
  return changed ? (out as unknown as Game) : g;
}

// --- missions ---

// The tick, at once: a daily is checked for today, anything else is done.
export function markChecked(g: Game, m: Mission, now = new Date()): Game {
  if (m.kind === 'daily') return g.checkedToday.includes(m.id) ? g : { ...g, checkedToday: [...g.checkedToday, m.id] };
  return { ...g, missions: g.missions.map((x) => (x.id === m.id ? { ...x, status: 'done', completed_at: now.toISOString() } : x)) };
}

// The server said no: the mission goes back the way it was.
export function unmarkChecked(g: Game, m: Mission): Game {
  if (m.kind === 'daily') return { ...g, checkedToday: g.checkedToday.filter((id) => id !== m.id) };
  return { ...g, missions: g.missions.map((x) => (x.id === m.id ? m : x)) };
}

export const TEMP_ID = 'temp-';

// An edit from the Mission Center, the way the server will make it (api/mission/edit.ts).
export function applyMissionEdit(g: Game, e: MissionEdit, now = new Date()): Game {
  const missions = g.missions;
  if (e.action === 'add') {
    const title = cleanTitle(e.title);
    const same = missions.filter((m) => m.kind === e.kind && m.status === 'open');
    const added: Mission = {
      id: `${TEMP_ID}${now.getTime()}`,
      title,
      kind: e.kind,
      status: 'open',
      parent_id: null,
      tier: e.kind === 'daily' ? 'tiny' : null,
      universal: false,
      sort: Math.max(-1, ...same.map((m) => m.sort)) + 1,
      notes: [],
      next_steps: [],
      source_dump_id: null,
      created_at: now.toISOString(),
      completed_at: null,
    } as Mission;
    return { ...g, missions: [added, ...missions] };
  }
  const m = missions.find((x) => x.id === e.mission_id);
  if (!m) return g;
  if (e.action === 'rename') return { ...g, missions: missions.map((x) => (x.id === m.id ? { ...x, title: cleanTitle(e.title) } : x)) };
  if (e.action === 'move') {
    const sorts = new Map(moveSorts(missions, m, e.dir).map((s) => [s.id, s.sort]));
    if (!sorts.size) return g;
    return { ...g, missions: missions.map((x) => (sorts.has(x.id) ? { ...x, sort: sorts.get(x.id)! } : x)) };
  }
  // remove: dropped, with the subs of a main
  const gone = new Set([m.id, ...(m.kind === 'main' ? missions.filter((s) => s.parent_id === m.id && s.status === 'open').map((s) => s.id) : [])]);
  return { ...g, missions: missions.map((x) => (gone.has(x.id) ? { ...x, status: 'dropped', completed_at: now.toISOString() } : x)) };
}

// --- memory ---

export type MemoryEdit =
  | { action: 'add'; block: string; title: string; body: string }
  | { action: 'update'; id: string; title: string; body: string }
  | { action: 'remove'; id: string };

export function applyMemoryEdit(g: Game, e: MemoryEdit, tempId: string, now = new Date()): Game {
  const clip = (title: string, body: string) => ({ title: title.trim().slice(0, 80), body: body.trim().slice(0, 400) });
  if (e.action === 'add') {
    const entry: MemoryEntry = { id: tempId, block: e.block, ...clip(e.title, e.body), edited_by_player: true, created_at: now.toISOString() } as MemoryEntry;
    return { ...g, memory: [...g.memory, entry] };
  }
  if (e.action === 'update') return { ...g, memory: g.memory.map((m) => (m.id === e.id ? { ...m, ...clip(e.title, e.body), edited_by_player: true } : m)) };
  return { ...g, memory: g.memory.filter((m) => m.id !== e.id) };
}

// The entry as it was before an edit, to put back if the server says no.
export function undoMemoryEdit(g: Game, e: MemoryEdit, before: MemoryEntry | undefined, tempId: string): Game {
  if (e.action === 'add') return { ...g, memory: g.memory.filter((m) => m.id !== tempId) };
  if (!before) return g;
  if (e.action === 'update') return { ...g, memory: g.memory.map((m) => (m.id === before.id ? before : m)) };
  return g.memory.some((m) => m.id === before.id) ? g : { ...g, memory: [...g.memory, before].sort((a, b) => a.created_at.localeCompare(b.created_at)) };
}
