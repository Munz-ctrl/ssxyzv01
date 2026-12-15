import type { SupabaseClient } from '@supabase/supabase-js';
import { REFUND_REASON } from '../../shared/level.js';
import type { ReceiptLine } from '../../shared/receipt.js';
import type { Fit, SheetKind } from '../../shared/sheet.js';
import { must } from './http.js';

// Premium animation requests (brief 03d, docs/ANIMATION.md):
// request -> cubes held (a negative ledger row), a `requested` row due in 72 h, Munzir told.
// No upload by then -> the cubes come back (a refund row that never counts as earned) and the
// request stays open, so he can still deliver it. Publishing marks it `ready`; the player sees
// `your walk is ready` on their next load.

export const HOLD_REASON = 'animation_hold';
export { REFUND_REASON };
export const DUE_HOURS = 72;

export interface AnimRow {
  id: string;
  user_id: string;
  avatar_id: string | null;
  kind: SheetKind;
  name: string | null;
  sheet_path: string | null;
  cols: number | null;
  rows: number | null;
  fps: number | null;
  fit: Fit | null;
  status: 'requested' | 'ready' | 'refunded';
  price: number;
  due_at: string | null;
  created_at: string;
  ready_at: string | null;
  refunded_at: string | null;
  announced_at: string | null;
}

export interface AnimStore {
  wallet(userId: string): Promise<number>;
  activeAvatar(userId: string): Promise<string | null>;
  openRequests(userId: string, kind: SheetKind): Promise<AnimRow[]>; // not ready yet
  insert(row: Partial<AnimRow>): Promise<AnimRow>;
  ledger(rows: { user_id: string; delta: number; reason: string }[]): Promise<void>;
  due(now: Date, userId?: string): Promise<AnimRow[]>; // requested, past due, nothing uploaded
  refund(id: string, now: Date): Promise<boolean>; // requested -> refunded; false if someone got there first
  unannounced(userId: string): Promise<AnimRow[]>;
  announce(ids: string[], now: Date): Promise<void>;
}

export class AnimError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requestAnimation(store: AnimStore, userId: string, kind: SheetKind, price: number, now: Date) {
  if (kind !== 'walk') throw new AnimError(400, 'only walk animations for now');
  const avatarId = await store.activeAvatar(userId);
  if (!avatarId) throw new AnimError(400, 'make your avatar first');
  const open = await store.openRequests(userId, kind);
  if (open.some((r) => r.avatar_id === avatarId)) throw new AnimError(409, 'already requested');
  if ((await store.wallet(userId)) < price) throw new AnimError(402, 'not enough cubes');
  const due = new Date(now.getTime() + DUE_HOURS * 3600 * 1000);
  // the row first: if the hold fails, nothing was paid and an open request is harmless
  const row = await store.insert({ user_id: userId, avatar_id: avatarId, kind, status: 'requested', price, due_at: due.toISOString() });
  if (price > 0) await store.ledger([{ user_id: userId, delta: -price, reason: HOLD_REASON }]);
  return row;
}

// Refunds every overdue request (for one player, or all of them from the admin page).
export async function refundOverdue(store: AnimStore, now: Date, userId?: string): Promise<AnimRow[]> {
  const done: AnimRow[] = [];
  for (const row of await store.due(now, userId)) {
    if (!(await store.refund(row.id, now))) continue;
    if (row.price > 0) await store.ledger([{ user_id: row.user_id, delta: row.price, reason: REFUND_REASON }]);
    done.push(row);
  }
  return done;
}

const kindName = (r: AnimRow) => (r.kind === 'custom' ? (r.name ?? 'animation') : r.kind);

// Lines for the player's next overlay: a new sheet is live, or a request was refunded.
export async function playerNews(store: AnimStore, userId: string, now: Date): Promise<{ lines: ReceiptLine[]; refunded: number }> {
  await refundOverdue(store, now, userId);
  const rows = await store.unannounced(userId);
  const lines: ReceiptLine[] = [];
  let refunded = 0;
  for (const r of rows) {
    if (r.status === 'ready') lines.push({ kind: 'line', text: `your ${kindName(r)} is ready` });
    if (r.status === 'refunded') {
      lines.push({ kind: 'line', text: `${kindName(r)} request refunded` });
      if (r.price > 0) lines.push({ kind: 'line', text: `+${r.price} cubes back` });
      refunded += r.price;
    }
  }
  if (rows.length) await store.announce(rows.map((r) => r.id), now);
  return { lines: lines.length ? [{ kind: 'head', text: '[ receipt ]' }, ...lines] : [], refunded };
}

export function supabaseAnimStore(db: SupabaseClient, walletTotal: (userId: string) => Promise<number>): AnimStore {
  return {
    wallet: walletTotal,
    async activeAvatar(userId) {
      const row = must(await db.from('ssx_profiles').select('active_avatar_id').eq('user_id', userId).maybeSingle(), 'profile') as {
        active_avatar_id: string | null;
      } | null;
      return row?.active_avatar_id ?? null;
    },
    async openRequests(userId, kind) {
      return must(await db.from('ssx_animations').select('*').eq('user_id', userId).eq('kind', kind).neq('status', 'ready'), 'open requests') as AnimRow[];
    },
    async insert(row) {
      return must(await db.from('ssx_animations').insert(row).select('*').single(), 'insert animation') as AnimRow;
    },
    async ledger(rows) {
      must(await db.from('ssx_ledger').insert(rows), 'ledger');
    },
    async due(now, userId) {
      let q = db.from('ssx_animations').select('*').eq('status', 'requested').is('sheet_path', null).lt('due_at', now.toISOString());
      if (userId) q = q.eq('user_id', userId);
      return must(await q, 'due requests') as AnimRow[];
    },
    async refund(id, now) {
      const rows = must(
        await db.from('ssx_animations').update({ status: 'refunded', refunded_at: now.toISOString(), announced_at: null }).eq('id', id).eq('status', 'requested').select('id'),
        'refund',
      ) as { id: string }[];
      return rows.length > 0;
    },
    async unannounced(userId) {
      return must(
        await db.from('ssx_animations').select('*').eq('user_id', userId).is('announced_at', null).in('status', ['ready', 'refunded']),
        'unannounced',
      ) as AnimRow[];
    },
    async announce(ids, now) {
      must(await db.from('ssx_animations').update({ announced_at: now.toISOString() }).in('id', ids), 'announce');
    },
  };
}

// Which way a new request reaches Munzir (03x): Resend's HTTP API when RESEND_API_KEY and
// ADMIN_EMAIL are set in Vercel, else only the admin page. The admin page shows which.
export type EmailSender = 'resend' | 'admin page only';
export const emailSender = (): EmailSender => (process.env.RESEND_API_KEY && process.env.ADMIN_EMAIL ? 'resend' : 'admin page only');

// Tells Munzir about a new request, and logs which sender was used.
export async function notifyAdmin(subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ADMIN_EMAIL;
  const from = process.env.RESEND_FROM ?? 'sunsex <onboarding@resend.dev>';
  if (!key || !to) {
    console.log(`[animation] ${subject} (email sender: admin page only, see /admin)`);
    return;
  }
  console.log(`[animation] ${subject} (email sender: resend)`);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, text }),
    });
    if (!res.ok) console.error('[animation] email failed:', res.status);
  } catch (err) {
    console.error('[animation] email failed:', err instanceof Error ? err.message : 'unknown');
  }
}
