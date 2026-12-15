// Dates the agents give back (brief 03y3). The models get the full local date with its year, but
// code still checks: "in 6 weeks" said on 2026-12-06 was once stored as 2026-01-17. A future phrase
// can never produce a past date. Pure functions on YYYY-MM-DD strings, no time zones.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const format = (d: Date) => d.toISOString().slice(0, 10);
export const isDate = (d: unknown): d is string => typeof d === 'string' && DATE.test(d) && !Number.isNaN(parse(d).getTime()) && format(parse(d)) === d;

export function addDays(today: string, n: number): string {
  return format(new Date(parse(today).getTime() + n * DAY_MS));
}

export function addMonths(today: string, n: number): string {
  const d = parse(today);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return format(d);
}

// "sunday 6 december 2026": what every agent gets beside today's YYYY-MM-DD.
export function longDate(today: string): string {
  const d = parse(today);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
  const month = d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }).toLowerCase();
  return `${weekday} ${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`;
}

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2, few: 3 };

// A relative phrase code can work out on its own: "in 6 weeks", "in a month", "tomorrow", "next
// week", "2 days from now". Null when the phrase is anything else.
export function relativeDate(whenText: string, today: string): string | null {
  const t = whenText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\bday after tomorrow\b/.test(t)) return addDays(today, 2);
  if (/\btomorrow\b/.test(t)) return addDays(today, 1);
  const m = t.match(/\b(?:in|within)\s+(?:a\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple|few)(?:\s+of)?\s+(day|week|month|year)s?\b/) ?? t.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple|few)\s+(day|week|month|year)s?\s+from now\b/);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBERS[m[1]];
    if (!n || n > 400) return null;
    if (m[2] === 'day') return addDays(today, n);
    if (m[2] === 'week') return addDays(today, 7 * n);
    if (m[2] === 'month') return addMonths(today, n);
    return addMonths(today, 12 * n);
  }
  if (/\bnext week\b/.test(t)) return addDays(today, 7);
  if (/\bnext month\b/.test(t)) return addMonths(today, 1);
  if (/\bnext year\b/.test(t)) return addMonths(today, 12);
  return null;
}

const FUTURE = /\b(in|within|next|tomorrow|coming|upcoming|from now|by|until|till|before|later|soon|this (?:week|month|year|weekend))\b/;
export const soundsFuture = (whenText: string) => FUTURE.test(whenText.toLowerCase());

// The date to store for an event. Code works out simple relative phrases itself; otherwise a
// future phrase that came back in the past is moved forward a year (the usual slip), and dropped
// if that still does not work.
export function eventDate(date: string | null, whenText: string, today: string): string | null {
  const rel = relativeDate(whenText, today);
  if (rel) return rel;
  if (!isDate(date)) return null;
  if (date >= today || !soundsFuture(whenText)) return date;
  return futureOnly(date, today);
}

// A deadline (a mission's due date) is never in the past: a year forward if that lands within the
// next year, else none.
export function futureOnly(date: string | null, today: string): string | null {
  if (!isDate(date)) return null;
  if (date >= today) return date;
  const next = addMonths(date, 12);
  return next >= today && next <= addMonths(today, 12) ? next : null;
}
