import { describe, expect, it } from 'vitest';
import { accountDump, capRows, GPS_REASON, missionPay } from './accountant.js';
import { loadRules, type CubeInput } from './rules.js';

const rules = loadRules();
const signals = (over: Partial<CubeInput> = {}): CubeInput => ({
  signals: [{ real: true, new: 1, specific: 1, reflective: 0 }],
  planned: false,
  closeRepeat: false,
  firstOfDay: false,
  earningDumpsToday: 0,
  earnedToday: 0,
  rareRoll: 0.99,
  ...over,
});

describe('accountant: missions', () => {
  it('pays tiers from config, dailies the warm-up amount, old missions the old amount', () => {
    for (const tier of ['tiny', 'small', 'medium', 'large', 'epic'] as const) {
      expect(missionPay({ kind: 'sub', tier }, rules)).toBe(rules.mission_tiers[tier]);
    }
    expect(missionPay({ kind: 'daily', tier: 'large' }, rules)).toBe(rules.daily_warmup.cubes);
    expect(missionPay({ kind: 'main', tier: null }, rules)).toBe(rules.mission_completed);
    expect(missionPay({ kind: 'main', tier: 'gigantic' }, rules)).toBe(rules.mission_completed);
  });

  it('caps in order and drops rows that end at zero', () => {
    const cap = rules.daily_cap;
    const out = capRows(
      [
        { reason: 'a', delta: 10 },
        { reason: 'b', delta: 10 },
        { reason: 'c', delta: 10 },
      ],
      cap - 15,
      rules,
    );
    expect(out.rows).toEqual([
      { reason: 'a', delta: 10 },
      { reason: 'b', delta: 5 },
    ]);
    expect(out.capped).toBe(true);
    expect(capRows([{ reason: 'a', delta: 3 }], 0, rules)).toEqual({ rows: [{ reason: 'a', delta: 3 }], capped: false });
  });
});

describe('accountant: an input', () => {
  it('adds the gps bonus once per day, only for real input', () => {
    const base = accountDump({ signals: signals(), gps: false, gpsPaidToday: false }, rules);
    const withGps = accountDump({ signals: signals(), gps: true, gpsPaidToday: false }, rules);
    expect(withGps.total - base.total).toBe(rules.proof_bonus.gps_location);
    expect(withGps.rows.find((r) => r.reason === GPS_REASON)?.delta).toBe(rules.proof_bonus.gps_location);

    expect(accountDump({ signals: signals(), gps: true, gpsPaidToday: true }, rules).total).toBe(base.total);
    const fake = signals({ signals: [{ real: false, new: 3, specific: 3, reflective: 3 }] });
    expect(accountDump({ signals: fake, gps: true, gpsPaidToday: false }, rules)).toEqual({ rows: [], total: 0, capped: false });
  });

  it('never passes the daily cap, gps included', () => {
    const out = accountDump({ signals: signals({ earnedToday: rules.daily_cap - 1 }), gps: true, gpsPaidToday: false }, rules);
    expect(out.total).toBe(1);
    expect(out.capped).toBe(true);
    expect(out.rows.some((r) => r.reason === GPS_REASON)).toBe(false);
  });

  it('cubes come only from signals: a request for cubes changes nothing by itself', () => {
    const plain = accountDump({ signals: signals(), gps: false, gpsPaidToday: false }, rules);
    expect(plain.rows.every((r) => ['base', 'new', 'specific', 'reflective'].includes(r.reason))).toBe(true);
    expect(plain.total).toBeGreaterThan(0);
  });
});
