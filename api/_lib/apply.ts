import type { SupabaseClient } from '@supabase/supabase-js';
import { must } from './http.js';
import type { SortedPart } from './sorter.js';

// Small helpers for saving sorted parts. Missions and memory moved to their agents in 03b
// (api/_lib/missions.ts, api/_lib/memory.ts); vault items are no longer written.

export const MAX_CHARS = 20000;
export const clean = (s: string | null | undefined, max = 2000) => (s ?? '').trim().slice(0, max);

// One line of agent text for the player: no line breaks, no em or en dashes (copy rule).
export const plainLine = (s: string | null | undefined, max = 400) =>
  clean(s, max).replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ') || null;

export function fallbackPart(text: string): SortedPart {
  return {
    label: 'dump',
    content: text,
    ambiguous: false,
    signals: { real: true, new: 0, specific: 0, reflective: 0, plan: false, heavy: false, risk: false },
    box_object: null,
    command_detail: null,
  };
}

export const hasRisk = (parts: SortedPart[]) => parts.some((p) => p.label === 'dump' && p.signals?.risk);
export const realParts = (parts: SortedPart[]) => parts.filter((p) => p.label === 'dump' && p.signals?.real);

export function partRows(parts: SortedPart[], dumpId: string, userId: string, agentVersion: string) {
  return parts.map((p, i) => ({
    dump_id: dumpId,
    user_id: userId,
    part_index: i,
    label: p.label,
    content: clean(p.content, MAX_CHARS),
    signals:
      p.label === 'dump'
        ? { ...(p.signals ?? {}), box_object: p.box_object, ambiguous: p.ambiguous }
        : { command_detail: p.command_detail, ambiguous: p.ambiguous },
    heavy: p.label === 'dump' && !!p.signals?.heavy,
    agent_version: agentVersion,
  }));
}

export async function saveWishlist(db: SupabaseClient, userId: string, dumpId: string, parts: SortedPart[]): Promise<number> {
  const rows = parts
    .filter((p) => p.label === 'wishlist')
    .map((p) => clean(p.command_detail) || clean(p.content))
    .filter(Boolean)
    .map((request) => ({ user_id: userId, request, source_dump_id: dumpId }));
  if (rows.length) must(await db.from('ssx_wishlist').insert(rows), 'wishlist');
  return rows.length;
}
