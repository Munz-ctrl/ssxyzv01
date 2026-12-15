import type { VercelRequest, VercelResponse } from '@vercel/node';
import { admin, requireUser } from './_lib/http.js';
import { BUCKET } from './_lib/jobs.js';

// POST /api/account (brief 03x), from Settings, each behind a typed confirmation:
//   { action: 'reset', confirm: 'reset' }   -> factory reset: every game row for the player in the
//                                              ssx_ tables and their storage files; the sign-in
//                                              stays and the app starts again as a new player
//   { action: 'delete', confirm: 'delete' } -> the reset, then the sign-in itself
//
// Only ssx_ tables are touched. Legacy tables point at auth.users too (locations.created_by with no
// action, dressup_personal_credits with cascade), so a hard delete of the sign-in would either fail
// or remove legacy rows. The sign-in is soft-deleted instead (Supabase admin API): it can no longer
// sign in, its email is freed, and no legacy row is touched or blocks it.

// Children before parents, so no foreign key between ssx_ tables stops a delete.
export const RESET_ORDER: [table: string, column: string][] = [
  ['ssx_room_objects', 'user_id'],
  ['ssx_mission_checks', 'user_id'],
  ['ssx_ledger', 'user_id'],
  ['ssx_dump_parts', 'user_id'],
  ['ssx_wishlist', 'user_id'],
  ['ssx_vault_items', 'user_id'],
  ['ssx_location_log', 'user_id'],
  ['ssx_memory', 'user_id'],
  ['ssx_missions', 'user_id'],
  ['ssx_animations', 'user_id'],
  ['ssx_profiles', 'user_id'],
  ['ssx_avatars', 'user_id'],
  ['ssx_jobs', 'user_id'],
  ['ssx_dumps', 'user_id'],
];

const MISSING_TABLE = new Set(['42P01', 'PGRST205']); // a table a later migration adds

export async function factoryReset(userId: string): Promise<{ rows: number; files: number }> {
  const db = admin();
  let rows = 0;
  for (const [table, column] of RESET_ORDER) {
    const { count, error } = await db.from(table).delete({ count: 'exact' }).eq(column, userId);
    if (error && MISSING_TABLE.has(error.code ?? '')) continue;
    if (error) throw new Error(`reset ${table}: ${error.message}`);
    rows += count ?? 0;
  }
  // the player's own photo objects (shared library objects stay for everyone else)
  const objects = await db.from('ssx_objects').delete({ count: 'exact' }).eq('created_by', userId).eq('shared', false);
  if (objects.error) throw new Error(`reset ssx_objects: ${objects.error.message}`);
  rows += objects.count ?? 0;
  const files = await removeFolder(userId);
  return { rows, files };
}

// Every file under {userId}/ in the bucket: avatars, photos, sheets, objects, surfaces.
async function removeFolder(prefix: string): Promise<number> {
  const store = admin().storage.from(BUCKET);
  const paths: string[] = [];
  const walk = async (dir: string) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await store.list(dir, { limit: 1000, offset });
      if (error) throw new Error(`list ${dir}: ${error.message}`);
      for (const item of data ?? []) {
        const path = `${dir}/${item.name}`;
        if (item.id) paths.push(path);
        else await walk(path); // a folder
      }
      if (!data || data.length < 1000) break;
    }
  };
  await walk(prefix);
  for (let i = 0; i < paths.length; i += 500) {
    const { error } = await store.remove(paths.slice(i, i + 500));
    if (error) throw new Error(`remove files: ${error.message}`);
  }
  return paths.length;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.action !== 'reset' && body.action !== 'delete') return res.status(400).json({ error: 'unknown action' });
    if (body.confirm !== body.action) return res.status(400).json({ error: `type ${body.action} to confirm` });

    const done = await factoryReset(userId);
    if (body.action === 'delete') {
      const { error } = await admin().auth.admin.deleteUser(userId, true);
      if (error) throw new Error(`delete sign-in: ${error.message}`);
    }
    console.log(`[account] ${body.action}: ${done.rows} rows, ${done.files} files`);
    return res.status(200).json({ ok: true, ...done });
  } catch (err) {
    console.error('[account] failed:', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
    return res.status(500).json({ error: 'that did not finish. try again.' });
  }
}
