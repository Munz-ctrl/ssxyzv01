// Pure helpers for the inner-layer windows (brief 03c), kept apart from the supabase client so
// they can be tested in node.

const BLOCK_NAMES: Record<string, string> = { about: 'about you', current_situation: 'current situation' };
export const blockName = (b: string) => BLOCK_NAMES[b] ?? b.replace(/_/g, ' ');

// The lines Input History shows under an input, read from ssx_dumps.route.results (03b).
export function changesFrom(route: unknown): string[] {
  const results = (route as { results?: Record<string, unknown> } | null)?.results;
  if (!results) return [];
  const out: string[] = [];
  const memory = results.memory as { edits?: { op: string; block: string; title: string }[] } | string | undefined;
  if (memory && typeof memory === 'object') {
    for (const e of memory.edits ?? []) {
      const sign = e.op === 'add' ? '+ ' : e.op === 'retire' ? '- ' : '~ ';
      out.push(`${sign}${blockName(e.block)}: ${e.title}`);
    }
  }
  const missions = results.missions as { lines?: string[]; edits?: string[]; done?: string[] } | string | undefined;
  if (missions && typeof missions === 'object') {
    // newer inputs keep the receipt's own mission lines; the first few only kept the agent's log
    if (missions.lines) out.push(...missions.lines);
    else out.push(...(missions.edits ?? []).map((l) => l.replace(/"/g, '')), ...(missions.done ?? []).map((l) => `done: ${l}`));
  }
  const loc = results.locator as { city?: string | null } | string | undefined;
  if (loc && typeof loc === 'object' && loc.city) out.push(`location: ${loc.city}`);
  return out;
}
