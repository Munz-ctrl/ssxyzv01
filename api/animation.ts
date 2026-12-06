import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AnimError, notifyAdmin, playerNews, requestAnimation, supabaseAnimStore } from './_lib/animations.js';
import { admin, requireUser, walletTotal } from './_lib/http.js';
import { loadRules } from './_lib/rules.js';
import type { SheetKind } from '../shared/sheet.js';

// POST /api/animation (brief 03d)
//   { action: 'request', kind: 'walk' }  holds costs.walk_animation cubes, ready within 72 h
//   { action: 'news' }                   on each load: refunds overdue requests, returns overlay lines
//                                        (`your walk is ready`, `walk request refunded`)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const store = supabaseAnimStore(admin(), walletTotal);
    const now = new Date();

    if (body.action === 'request') {
      const costs = loadRules().costs as Record<string, number | undefined>;
      const price = costs.walk_animation;
      if (typeof price !== 'number') return res.status(500).json({ error: 'no price set' });
      const row = await requestAnimation(store, userId, body.kind as SheetKind, price, now);
      await notifyAdmin('new walk animation request', `A player asked for a walk animation (${price} cubes held). Due ${row.due_at}. Open /admin to upload it.`);
      return res.status(200).json({ animation: { id: row.id, kind: row.kind, status: row.status, due_at: row.due_at, price: row.price }, wallet: await walletTotal(userId) });
    }

    if (body.action === 'news') {
      const news = await playerNews(store, userId, now);
      return res.status(200).json({ receipt: news.lines, cubes_awarded: 0, refunded: news.refunded, wallet: await walletTotal(userId) });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    if (err instanceof AnimError) return res.status(err.status).json({ error: err.message });
    console.error('[animation] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke. try again.' });
  }
}
