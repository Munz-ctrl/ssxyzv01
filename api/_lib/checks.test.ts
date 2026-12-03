import { describe, expect, it } from 'vitest';
import type { MissionRow } from './accountant.js';
import { checkMission, type CheckStore } from './checks.js';
import { loadRules } from './rules.js';

const rules = loadRules();

// The same contract as supabaseCheckStore, in memory.
function memoryStore(rows: MissionRow[], earned = 0) {
  const checks = new Set<string>();
  const ledger: { reason: string; delta: number }[] = [];
  const store: CheckStore = {
    async mission(id) {
      return rows.find((r) => r.id === id) ?? null;
    },
    async openSubs(mainId) {
      return rows.filter((r) => r.parent_id === mainId && r.kind === 'sub' && r.status === 'open');
    },
    async addCheck(id, day) {
      const key = `${id}@${day}`;
      if (checks.has(key)) return false;
      checks.add(key);
      return true;
    },
    async close(ids) {
      const hit = rows.filter((r) => ids.includes(r.id) && r.status === 'open');
      hit.forEach((r) => (r.status = 'done'));
      return hit.map((r) => r.id);
    },
    async earnedToday() {
      return earned + ledger.reduce((a, r) => a + r.delta, 0);
    },
    async ledger(r) {
      ledger.push(...r);
    },
  };
  return { store, ledger, checks };
}

const m = (id: string, over: Partial<MissionRow> = {}): MissionRow => ({
  id,
  title: id,
  kind: 'main',
  status: 'open',
  parent_id: null,
  tier: 'medium',
  universal: false,
  sort: 0,
  notes: [],
  ...over,
});

describe('checkMission', () => {
  it('a daily checks once per day and stays open', async () => {
    const rows = [m('water', { kind: 'daily', universal: true, tier: 'tiny' })];
    const { store, ledger } = memoryStore(rows);
    const first = await checkMission(store, 'water', '2026-12-03', rules);
    expect(first).toEqual({ ok: true, done: [{ id: 'water', title: 'water', kind: 'daily', cubes: rules.daily_warmup.cubes }], awarded: rules.daily_warmup.cubes, capped: false });
    expect(await checkMission(store, 'water', '2026-12-03', rules)).toEqual({ ok: false, error: 'already_checked' });
    expect((await checkMission(store, 'water', '2026-12-04', rules)).ok).toBe(true);
    expect(rows[0].status).toBe('open');
    expect(ledger).toEqual([
      { reason: 'daily_warmup', delta: rules.daily_warmup.cubes },
      { reason: 'daily_warmup', delta: rules.daily_warmup.cubes },
    ]);
  });

  it('finishing every sub finishes the main and pays its tier', async () => {
    const rows = [
      m('place', { tier: 'large' }),
      m('tour', { kind: 'sub', parent_id: 'place', tier: 'small' }),
      m('apply', { kind: 'sub', parent_id: 'place', tier: 'medium' }),
    ];
    const { store, ledger } = memoryStore(rows);
    const one = await checkMission(store, 'tour', '2026-12-03', rules);
    expect(one.ok && one.done.map((d) => d.id)).toEqual(['tour']);
    expect(rows[0].status).toBe('open');

    const two = await checkMission(store, 'apply', '2026-12-03', rules);
    expect(two.ok && two.done).toEqual([
      { id: 'apply', title: 'apply', kind: 'sub', cubes: rules.mission_tiers.medium },
      { id: 'place', title: 'place', kind: 'main', cubes: rules.mission_tiers.large },
    ]);
    expect(rows.every((r) => r.status === 'done')).toBe(true);
    expect(ledger.reduce((a, r) => a + r.delta, 0)).toBe(rules.mission_tiers.small + rules.mission_tiers.medium + rules.mission_tiers.large);
  });

  it('a double tap pays once', async () => {
    const rows = [m('today', { kind: 'today', tier: 'tiny' })];
    const { store, ledger } = memoryStore(rows);
    expect((await checkMission(store, 'today', '2026-12-03', rules)).ok).toBe(true);
    expect(await checkMission(store, 'today', '2026-12-03', rules)).toEqual({ ok: false, error: 'not_found' });
    expect(ledger).toEqual([{ reason: 'mission_completed', delta: rules.mission_tiers.tiny }]);
  });

  it('finishing a main by hand closes its open subs without paying them', async () => {
    const rows = [m('job', { tier: 'epic' }), m('cv', { kind: 'sub', parent_id: 'job', tier: 'small' })];
    const { store, ledger } = memoryStore(rows);
    const r = await checkMission(store, 'job', '2026-12-03', rules);
    expect(r.ok && r.awarded).toBe(rules.mission_tiers.epic);
    expect(rows[1].status).toBe('done');
    expect(ledger).toHaveLength(1);
  });

  it('respects the daily cap and unknown or closed missions', async () => {
    const rows = [m('big', { tier: 'epic' }), m('gone', { status: 'dropped' })];
    const { store } = memoryStore(rows, rules.daily_cap - 7);
    const r = await checkMission(store, 'big', '2026-12-03', rules);
    expect(r).toEqual({ ok: true, done: [{ id: 'big', title: 'big', kind: 'main', cubes: 7 }], awarded: 7, capped: true });
    expect(await checkMission(store, 'gone', '2026-12-03', rules)).toEqual({ ok: false, error: 'not_found' });
    expect(await checkMission(store, 'nope', '2026-12-03', rules)).toEqual({ ok: false, error: 'not_found' });
  });
});
