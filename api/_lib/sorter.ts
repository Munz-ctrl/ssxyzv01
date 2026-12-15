import { z } from 'zod';
import { longDate } from '../../shared/dates.js';
import { playerInput, runAgent } from './llm.js';
import { modelFor } from './rules.js';

// Sorter v2 (brief 03b): labels and signals as before, plus the routing plan, the place the
// player is now, a dated event, and the one hidden response. Missions, memory and location are
// written by the agents it routes to. Prompt: agent/sorter-prompt.md.

const Part = z.object({
  label: z.enum(['dump', 'space_edit', 'wishlist', 'avatar_change', 'sequel_image', 'spam']),
  content: z.string(),
  ambiguous: z.boolean(),
  signals: z
    .object({
      real: z.boolean(),
      new: z.number(),
      specific: z.number(),
      reflective: z.number(),
      plan: z.boolean(),
      heavy: z.boolean(),
      risk: z.boolean(),
    })
    .nullable(),
  box_object: z.string().nullable(),
  command_detail: z.string().nullable(),
});

export const ROUTES = ['memory', 'missions', 'locator', 'visual', 'calendar'] as const;
export type RouteAgent = (typeof ROUTES)[number];

const Sorted = z.object({
  parts: z.array(Part),
  route: z.array(z.object({ agent: z.enum(ROUTES), reason: z.string() })),
  place: z.string().nullable(),
  event: z.object({ what: z.string(), date: z.string().nullable(), when_text: z.string() }).nullable(),
  response: z.string().nullable(),
});

export type SortedPart = z.infer<typeof Part>;
export type Sorted = z.infer<typeof Sorted>;
export type Route = Sorted['route'];

export interface SorterContext {
  today: string;
  recent: { text: string; at: string }[];
  memory: { block: string; title: string; body: string }[];
  openMissions: { title: string; kind: string }[];
  photoUrl?: string | null; // 03f: a photo came with the input
}

export const sorterModel = () => modelFor('sorter');

export async function sortDump(text: string, context: SorterContext): Promise<Sorted> {
  const out = await runAgent(
    'sorter',
    Sorted,
    `Context (JSON): today's date, what the app remembers about the player, their open missions, and earlier inputs (newest first).\n` +
      `<context>\n${JSON.stringify({
        today: context.today,
        today_long: longDate(context.today), // 03y3: the weekday and the year, spelled out
        memory: context.memory,
        open_missions: context.openMissions,
        recent_inputs: context.recent,
      })}\n</context>\n\n` +
      `${context.photoUrl ? 'A photo came with this input (attached). ' : ''}The new input follows. ${playerInput('dump', text)}\n\nReturn JSON only.`,
    8000,
    context.photoUrl ? [context.photoUrl] : [],
  );
  if (!out.parts.length) throw new Error('sorter returned no parts');
  return out;
}
