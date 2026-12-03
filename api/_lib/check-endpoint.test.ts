import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { MissionRow } from './accountant.js';
import type { CheckStore } from './checks.js';

// The endpoint with auth and Supabase swapped for an in-memory store.
const DAILY = '11111111-1111-4111-8111-111111111111';
const MAIN = '22222222-2222-4222-8222-222222222222';
const SUB = '33333333-3333-4333-8333-333333333333';
let rows: MissionRow[] = [];
let checks = new Set<string>();
let ledger: { reason: string; delta: number }[] = [];

const store: CheckStore = {
  mission: async (id) => rows.find((r) => r.id === id) ?? null,
  openSubs: async (id) => rows.filter((r) => r.parent_id === id && r.status === 'open'),
  addCheck: async (id, day) => (checks.has(`${id}${day}`) ? false : (checks.add(`${id}${day}`), true)),
  close: async (ids) => rows.filter((r) => ids.includes(r.id) && r.status === 'open').map((r) => ((r.status = 'done'), r.id)),
  earnedToday: async () => ledger.reduce((a, r) => a + r.delta, 0),
  ledger: async (r) => void ledger.push(...r),
};

vi.mock('./http.js', async (original) => ({
  ...(await original<typeof import('./http.js')>()),
  admin: () => ({}),
  requireUser: async () => 'user-1',
  walletTotal: async () => ledger.reduce((a, r) => a + r.delta, 0),
  levelFields: async () => ({ level: 1, level_progress: 0, leveled_up: false }),
}));
vi.mock('./checks.js', async (original) => ({
  ...(await original<typeof import('./checks.js')>()),
  supabaseCheckStore: () => store,
}));

const { default: handler } = await import('../mission/check.js');
const { loadRules } = await import('./rules.js');
const rules = loadRules();

async function call(body: unknown) {
  const out: { status: number; json: Record<string, unknown> } = { status: 0, json: {} };
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(j: Record<string, unknown>) {
      out.json = j;
      return res;
    },
  };
  await handler({ method: 'POST', body } as VercelRequest, res as unknown as VercelResponse);
  return out;
}

const row = (id: string, over: Partial<MissionRow>): MissionRow => ({
  id,
  title: id.slice(0, 4),
  kind: 'main',
  status: 'open',
  parent_id: null,
  tier: 'medium',
  universal: false,
  sort: 0,
  notes: [],
  ...over,
});

beforeEach(() => {
  rows = [
    row(DAILY, { title: 'drink water', kind: 'daily', universal: true, tier: 'tiny' }),
    row(MAIN, { title: 'find a place', tier: 'large' }),
    row(SUB, { title: 'tour 2 rooms', kind: 'sub', parent_id: MAIN, tier: 'small' }),
  ];
  checks = new Set();
  ledger = [];
});

describe('POST /api/mission/check', () => {
  it('checks a daily once per day: 200, then 409', async () => {
    const first = await call({ mission_id: DAILY, tz_offset_min: -300 });
    expect(first.status).toBe(200);
    expect(first.json.cubes_awarded).toBe(rules.daily_warmup.cubes);
    expect((first.json.receipt as { text: string }[]).map((l) => l.text)).toContain('daily done: drink water');
    const again = await call({ mission_id: DAILY, tz_offset_min: -300 });
    expect(again.status).toBe(409);
    expect(ledger).toHaveLength(1);
  });

  it('the last sub pays itself and the main', async () => {
    const r = await call({ mission_id: SUB });
    expect(r.status).toBe(200);
    expect(r.json.cubes_awarded).toBe(rules.mission_tiers.small + rules.mission_tiers.large);
    expect((r.json.receipt as { kind: string; text: string }[]).filter((l) => l.kind === 'mission').map((l) => l.text)).toEqual([
      'mission done: tour 2 rooms',
      'mission done: find a place',
    ]);
    expect((await call({ mission_id: MAIN })).status).toBe(404);
  });

  it('rejects a bad id', async () => {
    expect((await call({ mission_id: 'x' })).status).toBe(400);
    expect((await call({})).status).toBe(400);
  });
});
