export type Label = 'dump' | 'space_edit' | 'wishlist' | 'avatar_change' | 'sequel_image' | 'spam';

export const COMMAND_LABELS: Label[] = ['space_edit', 'avatar_change', 'sequel_image'];

export interface ReceiptLine {
  kind: 'head' | 'cubes' | 'line' | 'mission' | 'note' | 'spam' | 'risk' | 'level';
  text: string;
  note?: string;
  cubes?: number;
}

export interface ReceiptInput {
  risk?: boolean;
  parts: { label: Label; content: string | null; command_detail?: string | null }[];
  cubes: number;
  capReached?: boolean;
  missionsCreated?: { title: string; steps: number }[];
  missionsUpdated?: { title: string }[];
  missionsDone?: { title: string; cubes: number; kind?: string }[];
  missionsRetired?: { title: string }[];
  dailiesAdded?: { title: string }[];
  todayUpdated?: number; // items in the new Today list
  memoryEdits?: number;
  location?: { city: string | null; cubes: number } | null;
  insights?: number;
  notes?: string[];
  wishlist?: number;
}

export const RISK_TEXT =
  'this sounds really heavy, and it matters. you do not have to carry it alone. ' +
  'if you might hurt yourself, call or text 988 (us) any time. ' +
  'if you are in immediate danger, call 911.';

const COMMAND_NAMES: Record<string, string> = {
  space_edit: 'space edit',
  avatar_change: 'avatar change',
  sequel_image: 'sequel image',
};

// 03y3: at most one short line per change. Titles are cut to fit one line; everything else stays
// in Input History.
export const RECEIPT_TITLE_MAX = 40;
export const short = (s: string, max = RECEIPT_TITLE_MAX) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
};

export function buildReceipt(input: ReceiptInput): ReceiptLine[] {
  if (input.risk) return [{ kind: 'risk', text: RISK_TEXT }];

  const lines: ReceiptLine[] = [];
  const dumpParts = input.parts.filter((p) => p.label === 'dump');
  const commands = input.parts.filter((p) => COMMAND_LABELS.includes(p.label));
  const wishlist = input.wishlist ?? input.parts.filter((p) => p.label === 'wishlist').length;
  const done = input.missionsDone ?? [];

  if (dumpParts.length || wishlist || done.length || input.dailiesAdded?.length) {
    lines.push({ kind: 'head', text: '[ receipt ]' });
    if (dumpParts.length) {
      lines.push({ kind: 'cubes', text: `+${input.cubes} cubes`, cubes: input.cubes });
      if (input.capReached) lines.push({ kind: 'line', text: 'daily cap reached' });
    }
    for (const m of input.missionsCreated ?? []) lines.push({ kind: 'mission', text: `+1 mission: ${short(m.title)}` });
    for (const m of input.missionsUpdated ?? []) lines.push({ kind: 'mission', text: `mission updated: ${short(m.title)}` });
    for (const m of input.dailiesAdded ?? []) lines.push({ kind: 'mission', text: `+1 daily: ${short(m.title)}` });
    for (const m of done) lines.push(...doneLines(m));
    for (const m of input.missionsRetired ?? []) lines.push({ kind: 'mission', text: `mission retired: ${short(m.title)}` });
    if (input.todayUpdated) lines.push({ kind: 'line', text: `today: ${input.todayUpdated} ${input.todayUpdated === 1 ? 'item' : 'items'}` });
    if (input.memoryEdits) lines.push({ kind: 'line', text: `memory: ${input.memoryEdits} ${input.memoryEdits === 1 ? 'edit' : 'edits'}` });
    if (input.location) {
      lines.push({ kind: 'line', text: `location: ${input.location.city ?? 'updated'}` });
      if (input.location.cubes) lines.push({ kind: 'cubes', text: `+${input.location.cubes} cubes gps`, cubes: input.location.cubes });
    }
    if (!dumpParts.length && input.capReached) lines.push({ kind: 'line', text: 'daily cap reached' });
    // insights and notes are no longer shown to the player (03a); the data stays in ssx_vault_items for 03b
    if (wishlist) lines.push({ kind: 'line', text: `+${wishlist} added to wishlist` });
  }

  if (commands.length) {
    lines.push({ kind: 'head', text: '[ command ]' });
    for (const c of commands) {
      const detail = (c.command_detail || c.content || '').trim();
      lines.push({ kind: 'line', text: `${COMMAND_NAMES[c.label]}: ${short(detail, 32)}` });
    }
  }

  if (!lines.length) lines.push({ kind: 'spam', text: '...' });
  return lines;
}

export const levelUpLine = (level: number): ReceiptLine => ({ kind: 'level', text: `level up: lv ${level}` });

function doneLines(m: { title: string; cubes: number; kind?: string }): ReceiptLine[] {
  return [
    { kind: 'mission', text: `${m.kind === 'daily' ? 'daily done' : 'mission done'}: ${short(m.title)}` },
    { kind: 'cubes', text: `+${m.cubes} cubes`, cubes: m.cubes },
  ];
}

// The receipt for a check-off from the Mission Center: one line per thing it finished.
export function checkReceipt(done: { title: string; cubes: number; kind?: string }[], capReached: boolean): ReceiptLine[] {
  const lines: ReceiptLine[] = [{ kind: 'head', text: '[ receipt ]' }, ...done.flatMap(doneLines)];
  if (capReached) lines.push({ kind: 'line', text: 'daily cap reached' });
  return lines;
}

export const missionDoneReceipt = (title: string, cubes: number, capReached: boolean) =>
  checkReceipt([{ title, cubes }], capReached);

// The player's local date (YYYY-MM-DD). tzOffsetMin = minutes east of UTC.
export function localDay(now: Date, tzOffsetMin: number): string {
  return new Date(now.getTime() + tzOffsetMin * 60000).toISOString().slice(0, 10);
}

// Start of the player's local day as a UTC instant. tzOffsetMin = minutes east of UTC.
export function dayStart(now: Date, tzOffsetMin: number): Date {
  const shifted = now.getTime() + tzOffsetMin * 60000;
  const floored = Math.floor(shifted / 86400000) * 86400000;
  return new Date(floored - tzOffsetMin * 60000);
}

export const MISSION_REASON = 'mission_completed';
