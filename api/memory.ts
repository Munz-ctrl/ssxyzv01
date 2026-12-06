import type { VercelRequest, VercelResponse } from '@vercel/node';
import { admin, must, requireUser } from './_lib/http.js';
import { BLOCKS } from './_lib/memory.js';

// POST /api/memory (brief 03c): the player adds or removes their own memory entries.
//   { action: 'add', block, title, body }  marked edited_by_player, so the memory agent never changes it
//   { action: 'remove', id }
// Editing an existing entry goes straight from the client (own-row update policy + trigger, 03b).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const line = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const db = admin();

    if (body.action === 'add') {
      const block = (BLOCKS as readonly unknown[]).includes(body.block) ? body.block : null;
      const title = line(body.title, 80);
      if (!block || !title) return res.status(400).json({ error: 'needs a title' });
      const row = must(
        await db
          .from('ssx_memory')
          .insert({ user_id: userId, block, title, body: line(body.body, 400), edited_by_player: true })
          .select('id')
          .single(),
        'add memory',
      ) as { id: string };
      return res.status(200).json({ ok: true, id: row.id });
    }

    if (body.action === 'remove') {
      if (typeof body.id !== 'string' || !UUID.test(body.id)) return res.status(400).json({ error: 'bad id' });
      must(await db.from('ssx_memory').delete().eq('id', body.id).eq('user_id', userId), 'remove memory');
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    console.error('[memory] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke' });
  }
}
