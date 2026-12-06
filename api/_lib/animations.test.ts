import { describe, expect, it } from 'vitest';
import { lifetimeEarned } from '../../shared/level.js';
import { adminIds, sheetPathOk } from '../admin.js';
import { AnimError, HOLD_REASON, playerNews, REFUND_REASON, refundOverdue, requestAnimation, type AnimRow, type AnimStore } from './animations.js';

const U = '11111111-1111-4111-8111-111111111111';
const AV = 'aaaaaaaa-0000-4000-8000-000000000001';

function memoryStore(start = 2500) {
  const rows: AnimRow[] = [];
  const ledger: { user_id: string; delta: number; reason: string }[] = [{ user_id: U, delta: start, reason: 'dump' }];
  let n = 0;
  const store: AnimStore = {
    wallet: async (u) => ledger.filter((l) => l.user_id === u).reduce((a, l) => a + l.delta, 0),
    activeAvatar: async () => AV,
    openRequests: async (u, kind) => rows.filter((r) => r.user_id === u && r.kind === kind && r.status !== 'ready'),
    insert: async (row) => {
      const r = { id: `r${++n}`, created_at: new Date().toISOString(), sheet_path: null, announced_at: null, ready_at: null, refunded_at: null, ...row } as AnimRow;
      rows.push(r);
      return r;
    },
    ledger: async (more) => void ledger.push(...more),
    due: async (now, u) => rows.filter((r) => r.status === 'requested' && !r.sheet_path && new Date(r.due_at!) < now && (!u || r.user_id === u)),
    refund: async (id, now) => {
      const r = rows.find((x) => x.id === id && x.status === 'requested');
      if (!r) return false;
      Object.assign(r, { status: 'refunded', refunded_at: now.toISOString(), announced_at: null });
      return true;
    },
    unannounced: async (u) => rows.filter((r) => r.user_id === u && !r.announced_at && r.status !== 'requested'),
    announce: async (ids, now) => rows.filter((r) => ids.includes(r.id)).forEach((r) => (r.announced_at = now.toISOString())),
  };
  return { store, rows, ledger };
}

const t0 = new Date('2026-12-05T12:00:00Z');
const hours = (h: number) => new Date(t0.getTime() + h * 3600 * 1000);

describe('walk requests (03d)', () => {
  it('holds the cubes and is due in 72 h', async () => {
    const { store, ledger } = memoryStore();
    const row = await requestAnimation(store, U, 'walk', 2000, t0);
    expect(row.status).toBe('requested');
    expect(row.due_at).toBe(hours(72).toISOString());
    expect(ledger.at(-1)).toEqual({ user_id: U, delta: -2000, reason: HOLD_REASON });
    expect(await store.wallet(U)).toBe(500);
  });

  it('refuses without enough cubes, twice for the same avatar, or a kind it does not sell', async () => {
    const poor = memoryStore(100);
    await expect(requestAnimation(poor.store, U, 'walk', 2000, t0)).rejects.toMatchObject({ status: 402 });
    expect(poor.rows).toHaveLength(0);
    const { store } = memoryStore();
    await requestAnimation(store, U, 'walk', 2000, t0);
    await expect(requestAnimation(store, U, 'walk', 2000, t0)).rejects.toBeInstanceOf(AnimError);
    await expect(requestAnimation(store, U, 'idle', 2000, t0)).rejects.toMatchObject({ status: 400 });
  });

  it('refunds once after 72 h with no upload, and the request stays open', async () => {
    const { store, rows, ledger } = memoryStore();
    await requestAnimation(store, U, 'walk', 2000, t0);
    expect(await refundOverdue(store, hours(71), U)).toHaveLength(0);
    expect(await refundOverdue(store, hours(73), U)).toHaveLength(1);
    expect(await refundOverdue(store, hours(74), U)).toHaveLength(0); // never twice
    expect(ledger.filter((l) => l.reason === REFUND_REASON)).toEqual([{ user_id: U, delta: 2000, reason: REFUND_REASON }]);
    expect(await store.wallet(U)).toBe(2500);
    expect(rows[0].status).toBe('refunded');
    // still open for Munzir, and a new request is not allowed on top of it
    expect(await store.openRequests(U, 'walk')).toHaveLength(1);
  });

  it('a refund never counts as earned', () => {
    expect(lifetimeEarned([{ delta: 50, reason: 'dump' }, { delta: 2000, reason: REFUND_REASON }, { delta: -2000, reason: HOLD_REASON }])).toBe(50);
  });

  it('a delivered upload is not refunded', async () => {
    const { store, rows } = memoryStore();
    await requestAnimation(store, U, 'walk', 2000, t0);
    rows[0].sheet_path = `${U}/animations/x.png`;
    expect(await refundOverdue(store, hours(80), U)).toHaveLength(0);
  });

  it('tells the player once: refunded, then ready', async () => {
    const { store, rows } = memoryStore();
    await requestAnimation(store, U, 'walk', 2000, t0);
    const first = await playerNews(store, U, hours(73));
    expect(first.lines.map((l) => l.text)).toEqual(['[ receipt ]', 'walk request refunded', '+2000 cubes back']);
    expect(first.refunded).toBe(2000);
    expect((await playerNews(store, U, hours(74))).lines).toEqual([]);
    // Munzir uploads late: it goes live and the player hears about it
    Object.assign(rows[0], { status: 'ready', sheet_path: 'p', announced_at: null });
    expect((await playerNews(store, U, hours(75))).lines.map((l) => l.text)).toEqual(['[ receipt ]', 'your walk is ready']);
  });
});

describe('admin gate (03d)', () => {
  it('reads admin ids from the env and checks sheet paths', () => {
    expect([...adminIds(`${U}, nope ,${AV}`)]).toEqual([U, AV]);
    expect(adminIds(undefined).size).toBe(0);
    expect(sheetPathOk(`${U}/animations/${AV}.png`, U)).toBe(true);
    expect(sheetPathOk(`${AV}/animations/${AV}.png`, U)).toBe(false);
    expect(sheetPathOk(`${U}/avatars/${AV}.png`, U)).toBe(false);
    expect(sheetPathOk(`${U}/animations/../x.png`, U)).toBe(false);
  });
});
