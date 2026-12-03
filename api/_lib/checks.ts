import type { SupabaseClient } from '@supabase/supabase-js';
import { MISSION_REASON } from '../../shared/receipt.js';
import { capRows, DAILY_REASON, missionPay, type MissionRow } from './accountant.js';
import { must, todayEarnings } from './http.js';
import type { CubeRules } from './rules.js';

// Checking off a mission (brief 03b), shared by POST /api/mission/check and the missions agent's
// `done` edits. A daily is checked once per local day and stays open. A main, sub or today item
// closes and pays its tier. Closing the last open sub of a main closes the main and pays its tier.
// Every close goes through a status = 'open' filter and every daily check through a unique key,
// so a double tap or two requests at once pay once.

export interface CheckStore {
  mission(id: string): Promise<MissionRow | null>;
  openSubs(mainId: string): Promise<MissionRow[]>;
  addCheck(missionId: string, day: string): Promise<boolean>; // false when already checked that day
  close(ids: string[]): Promise<string[]>; // closes the ones still open, returns those ids
  earnedToday(): Promise<number>;
  ledger(rows: { reason: string; delta: number }[]): Promise<void>;
}

export interface CheckDone {
  id: string;
  title: string;
  kind: MissionRow['kind'];
  cubes: number;
}

export type CheckResult =
  | { ok: true; done: CheckDone[]; awarded: number; capped: boolean }
  | { ok: false; error: 'not_found' | 'already_checked' };

export async function checkMission(store: CheckStore, missionId: string, day: string, rules: CubeRules): Promise<CheckResult> {
  const m = await store.mission(missionId);
  if (!m || m.status !== 'open') return { ok: false, error: 'not_found' };

  const earned: (CheckDone & { reason: string })[] = [];
  if (m.kind === 'daily') {
    if (!(await store.addCheck(m.id, day))) return { ok: false, error: 'already_checked' };
    earned.push({ id: m.id, title: m.title, kind: m.kind, cubes: missionPay(m, rules), reason: DAILY_REASON });
  } else {
    if (!(await store.close([m.id])).includes(m.id)) return { ok: false, error: 'not_found' };
    earned.push({ id: m.id, title: m.title, kind: m.kind, cubes: missionPay(m, rules), reason: MISSION_REASON });

    if (m.kind === 'sub' && m.parent_id) {
      const parent = await store.mission(m.parent_id);
      if (parent?.status === 'open' && parent.kind === 'main' && !(await store.openSubs(parent.id)).length) {
        if ((await store.close([parent.id])).includes(parent.id)) {
          earned.push({ id: parent.id, title: parent.title, kind: parent.kind, cubes: missionPay(parent, rules), reason: MISSION_REASON });
        }
      }
    }
    // finishing a main by hand closes what is left of it; skipped steps pay nothing
    if (m.kind === 'main') {
      const rest = await store.openSubs(m.id);
      if (rest.length) await store.close(rest.map((s) => s.id));
    }
  }

  const paid = capRows(
    earned.map((e) => ({ reason: e.reason, delta: e.cubes, id: e.id })),
    await store.earnedToday(),
    rules,
  );
  if (paid.rows.length) await store.ledger(paid.rows.map(({ reason, delta }) => ({ reason, delta })));
  const cubesFor = new Map(paid.rows.map((r) => [r.id, r.delta]));
  const done = earned.map(({ reason: _r, ...e }) => ({ ...e, cubes: cubesFor.get(e.id) ?? 0 }));
  return { ok: true, done, awarded: paid.rows.reduce((a, r) => a + r.delta, 0), capped: paid.capped };
}

export const MISSION_COLUMNS = 'id, title, kind, status, parent_id, tier, universal, sort, notes';

// The Supabase side of CheckStore. dumpId ties ledger rows to the input that finished the mission.
export function supabaseCheckStore(
  db: SupabaseClient,
  userId: string,
  o: { now: Date; tzOffsetMin: number; dumpId?: string; rulesVersion: string },
): CheckStore {
  return {
    async mission(id) {
      return must(
        await db.from('ssx_missions').select(MISSION_COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle(),
        'mission',
      ) as MissionRow | null;
    },
    async openSubs(mainId) {
      return must(
        await db.from('ssx_missions').select(MISSION_COLUMNS).eq('parent_id', mainId).eq('user_id', userId).eq('kind', 'sub').eq('status', 'open'),
        'open subs',
      ) as MissionRow[];
    },
    async addCheck(missionId, day) {
      const { error } = await db.from('ssx_mission_checks').insert({ mission_id: missionId, user_id: userId, day });
      if (!error) return true;
      if (error.code === '23505') return false;
      throw new Error(`mission check: ${error.message}`);
    },
    async close(ids) {
      if (!ids.length) return [];
      const rows = must(
        await db
          .from('ssx_missions')
          .update({ status: 'done', completed_at: o.now.toISOString() })
          .in('id', ids)
          .eq('user_id', userId)
          .eq('status', 'open')
          .select('id'),
        'close missions',
      ) as { id: string }[];
      return rows.map((r) => r.id);
    },
    async earnedToday() {
      return (await todayEarnings(userId, o.now, o.tzOffsetMin)).earned;
    },
    async ledger(rows) {
      must(
        await db.from('ssx_ledger').insert(
          rows.map((r) => ({ ...r, user_id: userId, dump_id: o.dumpId ?? null, rules_version: o.rulesVersion })),
        ),
        'insert ledger',
      );
    },
  };
}
