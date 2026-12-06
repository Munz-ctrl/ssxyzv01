import type { VercelRequest, VercelResponse } from '@vercel/node';
import { admin, levelFields, must, requireUser, walletTotal } from './_lib/http.js';
import { BLOCKS } from './_lib/memory.js';
import { answerProfile, ProfileError, supabaseProfileStore } from './_lib/profile.js';
import { loadRules } from './_lib/rules.js';

// POST /api/memory (brief 03c): the player adds or removes their own memory entries.
//   { action: 'add', block, title, body }  marked edited_by_player, so the memory agent never changes it
//   { action: 'remove', id }
//   { action: 'profile', question_id, text }  a profile completion answer (03d2): memory entry + cubes once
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

    // 03d2: a profile completion answer. Pays profile_question once per question, ever.
    if (body.action === 'profile') {
      const rules = loadRules();
      const result = await answerProfile(supabaseProfileStore(db, userId, rules.rules_version), body.question_id, body.text, rules.profile_question);
      return res.status(200).json({
        receipt: result.receipt,
        cubes_awarded: result.paid,
        wallet: await walletTotal(userId),
        memory_id: result.memoryId,
        ...(await levelFields(userId, result.paid, result.receipt)),
      });
    }

    if (body.action === 'remove') {
      if (typeof body.id !== 'string' || !UUID.test(body.id)) return res.status(400).json({ error: 'bad id' });
      must(await db.from('ssx_memory').delete().eq('id', body.id).eq('user_id', userId), 'remove memory');
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    if (err instanceof ProfileError) return res.status(err.status).json({ error: err.message });
    console.error('[memory] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke' });
  }
}
