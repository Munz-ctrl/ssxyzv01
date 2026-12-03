import { computeCubes, tierCubes, type CubeInput, type CubeRules } from './rules.js';

// The accountant (brief 03b): the only code that turns events into cube amounts. Pure functions,
// so every number is testable. The AI never writes a cube number; it only picks tiers and signals.

export interface MissionRow {
  id: string;
  title: string;
  kind: 'main' | 'sub' | 'today' | 'daily';
  status: 'open' | 'done' | 'dropped';
  parent_id: string | null;
  tier: string | null;
  universal: boolean;
  sort: number;
  notes: unknown;
}

export interface LedgerRow {
  reason: string;
  delta: number;
}

export const DAILY_REASON = 'daily_warmup';
export const GPS_REASON = 'gps_location';

// What finishing (or checking, for a daily) this mission pays before the daily cap.
export function missionPay(m: Pick<MissionRow, 'kind' | 'tier'>, rules: CubeRules): number {
  return m.kind === 'daily' ? rules.daily_warmup.cubes : tierCubes(m.tier, rules);
}

// Trims amounts in order so the day never passes the cap. Rows that end at 0 are dropped.
export function capRows<T extends LedgerRow>(rows: T[], earnedToday: number, rules: CubeRules): { rows: T[]; capped: boolean } {
  let left = Math.max(0, rules.daily_cap - earnedToday);
  let capped = false;
  const out: T[] = [];
  for (const r of rows) {
    const delta = Math.min(r.delta, left);
    if (delta < r.delta) capped = true;
    left -= delta;
    if (delta > 0) out.push({ ...r, delta });
  }
  return { rows: out, capped };
}

export interface DumpAccount {
  signals: CubeInput;
  gps: boolean; // the client sent live GPS with this input
  gpsPaidToday: boolean; // the GPS bonus is once per local day, so it cannot be farmed per input
}

// Cubes for one input: signals as before (config/cubes.json), then the GPS proof bonus, all under the cap.
export function accountDump(input: DumpAccount, rules: CubeRules) {
  const cubes = computeCubes(input.signals, rules);
  const rows: LedgerRow[] = [...cubes.rows];
  let capped = cubes.capReached;
  const real = input.signals.signals.some((s) => s.real);
  if (input.gps && !input.gpsPaidToday && real && rules.proof_bonus.gps_location > 0) {
    const bonus = capRows([{ reason: GPS_REASON, delta: rules.proof_bonus.gps_location }], input.signals.earnedToday + cubes.total, rules);
    rows.push(...bonus.rows);
    capped ||= bonus.capped;
  }
  return { rows, total: rows.reduce((a, r) => a + r.delta, 0), capped };
}
