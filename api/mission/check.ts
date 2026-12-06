import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkReceipt, localDay } from '../../shared/receipt.js';
import { checkMission, supabaseCheckStore } from '../_lib/checks.js';
import { admin, levelFields, requireUser, tzOffset, walletTotal } from '../_lib/http.js';
import { loadRules } from '../_lib/rules.js';
import { dropRewardBoxes } from '../_lib/tools/makeObject.js';

// POST /api/mission/check { mission_id, tz_offset_min } (brief 03b)
// A daily: checked for today, once, pays daily_warmup.cubes. A main, sub or today item: done,
// pays its tier; the last sub of a main also finishes the main and pays its tier.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    const missionId = body.mission_id;
    if (typeof missionId !== 'string' || !UUID.test(missionId)) {
      return res.status(400).json({ error: 'bad mission id' });
    }

    const rules = loadRules();
    const now = new Date();
    const tz = tzOffset(body.tz_offset_min);
    const store = supabaseCheckStore(admin(), userId, { now, tzOffsetMin: tz, rulesVersion: rules.rules_version });
    const result = await checkMission(store, missionId, localDay(now, tz), rules);
    if (!result.ok) {
      return result.error === 'already_checked'
        ? res.status(409).json({ error: 'already checked today' })
        : res.status(404).json({ error: 'no open mission with that id' });
    }

    const lines = checkReceipt(result.done, result.capped);
    // 03f: a finished main quest drops a reward box in the room
    const boxes = await dropRewardBoxes(userId, result.done).catch((err) => {
      console.error('[mission/check] reward box failed:', err instanceof Error ? err.message : 'unknown');
      return 0;
    });
    if (boxes) lines.push({ kind: 'note', text: 'a box dropped in your room' });
    return res.status(200).json({
      receipt: lines,
      cubes_awarded: result.awarded,
      boxes,
      wallet: await walletTotal(userId),
      ...(await levelFields(userId, result.awarded, lines)),
    });
  } catch (err) {
    console.error('[mission/check] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke' });
  }
}
