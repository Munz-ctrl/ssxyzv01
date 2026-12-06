import type { MissionRow } from './accountant.js';

// Player edits from the Mission Center (brief 03c), kept pure so they can be tested.
// The writes happen in api/mission/edit.ts with the service role.

export const PLAYER_TITLE_MAX = 90;

export const cleanTitle = (s: unknown) =>
  typeof s === 'string' ? s.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, PLAYER_TITLE_MAX) : '';

type Row = Pick<MissionRow, 'id' | 'kind' | 'parent_id' | 'sort' | 'status'> & { created_at?: string };

// Missions that share a list with `m`: same kind, same main for subs, still open, in shown order.
export function siblings<T extends Row>(rows: T[], m: Row): T[] {
  return rows
    .filter((r) => r.status === 'open' && r.kind === m.kind && (m.kind !== 'sub' || r.parent_id === m.parent_id))
    .sort((a, b) => a.sort - b.sort || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
}

// Moving one place up or down. Returns the new sort for every sibling whose sort changes.
export function moveSorts<T extends Row>(rows: T[], m: Row, dir: 'up' | 'down'): { id: string; sort: number }[] {
  const list = siblings(rows, m);
  const i = list.findIndex((r) => r.id === m.id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return [];
  [list[i], list[j]] = [list[j], list[i]];
  return list.flatMap((r, k) => (r.sort === k ? [] : [{ id: r.id, sort: k }]));
}
