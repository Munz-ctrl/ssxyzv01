import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { MissionRow } from '../_lib/accountant.js';
import { MISSION_COLUMNS } from '../_lib/checks.js';
import { cleanTitle, moveSorts } from '../_lib/edits.js';
import { admin, must, requireUser } from '../_lib/http.js';
import { loadDailies } from '../_lib/rules.js';

// POST /api/mission/edit (brief 03c): the player's own changes in the Mission Center.
//   { action: 'add', kind: 'main' | 'daily', title }   main: no tier yet, the missions agent sizes it on the next input
//   { action: 'rename', mission_id, title }            universal warm-ups keep their names
//   { action: 'move', mission_id, dir: 'up' | 'down' }
//   { action: 'remove', mission_id }                   status 'dropped', shown under `done and removed`; never deleted
// Nothing here pays cubes.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const db = admin();
    const open = must(
      await db.from('ssx_missions').select(`${MISSION_COLUMNS}, created_at`).eq('user_id', userId).eq('status', 'open').limit(500),
      'open missions',
    ) as (MissionRow & { created_at: string })[];

    if (body.action === 'add') {
      const kind = body.kind === 'daily' ? 'daily' : body.kind === 'main' ? 'main' : null;
      const title = cleanTitle(body.title);
      if (!kind || !title) return res.status(400).json({ error: 'needs a title' });
      const same = open.filter((m) => m.kind === kind);
      if (same.some((m) => m.title.toLowerCase() === title.toLowerCase())) return res.status(409).json({ error: 'already on the list' });
      if (kind === 'daily' && same.filter((m) => !m.universal).length >= loadDailies().player_max) {
        return res.status(409).json({ error: 'that is a lot of dailies. remove one first.' });
      }
      must(
        await db.from('ssx_missions').insert({
          user_id: userId,
          title,
          kind,
          tier: kind === 'daily' ? 'tiny' : null,
          sort: Math.max(-1, ...same.map((m) => m.sort)) + 1,
          status: 'open',
        }),
        'add mission',
      );
      return res.status(200).json({ ok: true });
    }

    const id = body.mission_id;
    if (typeof id !== 'string' || !UUID.test(id)) return res.status(400).json({ error: 'bad mission id' });
    const m = open.find((r) => r.id === id);
    if (!m) return res.status(404).json({ error: 'no open mission with that id' });

    if (body.action === 'rename') {
      const title = cleanTitle(body.title);
      if (!title) return res.status(400).json({ error: 'needs a title' });
      if (m.universal) return res.status(409).json({ error: 'built-in warm-ups keep their names' });
      must(await db.from('ssx_missions').update({ title }).eq('id', id).eq('user_id', userId), 'rename');
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'move') {
      const dir = body.dir === 'up' ? 'up' : body.dir === 'down' ? 'down' : null;
      if (!dir) return res.status(400).json({ error: 'bad direction' });
      for (const s of moveSorts(open, m, dir)) {
        must(await db.from('ssx_missions').update({ sort: s.sort }).eq('id', s.id).eq('user_id', userId), 'move');
      }
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'remove') {
      const ids = [id, ...(m.kind === 'main' ? open.filter((s) => s.parent_id === id).map((s) => s.id) : [])];
      must(
        await db.from('ssx_missions').update({ status: 'dropped', completed_at: new Date().toISOString() }).in('id', ids).eq('user_id', userId).eq('status', 'open'),
        'remove',
      );
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    console.error('[mission/edit] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke' });
  }
}
