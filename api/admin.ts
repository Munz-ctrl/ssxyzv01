import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { halfPath, type SheetKind } from '../shared/sheet.js';
import { emailSender, refundOverdue, supabaseAnimStore, type AnimRow } from './_lib/animations.js';
import { admin, must, requireUser, walletTotal } from './_lib/http.js';
import { readFile, signedUrl, ToolError, upload, uploadSlot } from './_lib/jobs.js';
import { animationConfig, halfSheet, inspectSheet } from './_lib/sheets.js';
import { starterList, startStarterPicture, syncStarters } from './_lib/tools/starters.js';

// POST /api/admin (brief 03d): Munzir's animation desk. Only user ids in ADMIN_USER_IDS get in;
// everyone else gets a plain 404, so the page does not show it exists.
//   { action: 'list' }                                   open requests, recent sheets, avatars to upload for
//   { action: 'upload_url', avatar_id }                  a one-time upload slot in that player's folder
//   { action: 'inspect', avatar_id, kind, path, cols?, rows?, fps? }  size, grid, alpha, fit, drift + preview url
//   { action: 'publish', avatar_id, kind, path, request_id?, name?, cols?, rows?, fps? }
//        fits again on the server and makes it live: the request turns `ready`, or a new ready row.
//        A half-size WebP goes beside it (<name>.half.webp, 03p): the room loads that one.
//   { action: 'starters' }                               the starter objects and their pictures (03y3)
//   { action: 'starter_picture', key }                   draw a starter once with the object pipeline; poll /api/objects status

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: SheetKind[] = ['idle', 'walk', 'custom'];

export function adminIds(env = process.env.ADMIN_USER_IDS): Set<string> {
  return new Set((env ?? '').split(/[\s,]+/).filter((id) => UUID.test(id)));
}

// A sheet path the admin may use: inside the avatar owner's own animations folder.
export const sheetPathOk = (path: unknown, ownerId: string): path is string =>
  typeof path === 'string' && new RegExp(`^${ownerId}/animations/[0-9a-f-]{36}\\.png$`, 'i').test(path);

interface AvatarRow {
  id: string;
  user_id: string;
  image_path: string;
  height_m: number | null;
  created_at?: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    if (!adminIds().has(userId)) return res.status(404).json({ error: 'not found' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const db = admin();
    const now = new Date();

    const avatar = async (id: unknown): Promise<AvatarRow | null> => {
      if (typeof id !== 'string' || !UUID.test(id)) return null;
      return must(await db.from('ssx_avatars').select('id, user_id, image_path, height_m').eq('id', id).maybeSingle(), 'avatar') as AvatarRow | null;
    };
    const names = async (ids: string[]) => {
      if (!ids.length) return new Map<string, string>();
      const rows = must(await db.from('ssx_profiles').select('user_id, display_name').in('user_id', ids), 'names') as { user_id: string; display_name: string | null }[];
      return new Map(rows.map((r) => [r.user_id, r.display_name ?? 'player']));
    };
    const thumb = async (path: string | null | undefined) => (path ? await signedUrl(path).catch(() => null) : null);

    // 03y3: the client asks once whether to show the dev trace
    if (body.action === 'me') return res.status(200).json({ admin: true });

    if (body.action === 'starters') {
      await syncStarters();
      const rows = must(await db.from('ssx_objects').select('id, ref_image_path').eq('source', 'starter'), 'starters') as { id: string; ref_image_path: string | null }[];
      const made = new Map(rows.map((r) => [r.id, r.ref_image_path]));
      return res.status(200).json({
        starters: await Promise.all(
          starterList().map(async (s) => {
            const path = made.get(`starter_${s.key}`);
            return { key: s.key, name: s.name, look: s.look, picture: path ? await thumb(path) : s.picture, made: !!path };
          }),
        ),
      });
    }

    if (body.action === 'starter_picture') return res.status(200).json(await startStarterPicture(userId, body.key));

    if (body.action === 'list') {
      // the refund check runs here too, so overdue requests come back even if the player never returns
      const refunded = await refundOverdue(supabaseAnimStore(db, walletTotal), now);
      const email = emailSender(); // 03x: how a new walk request reaches Munzir
      const open = must(await db.from('ssx_animations').select('*').neq('status', 'ready').order('due_at', { ascending: true }).limit(100), 'open') as AnimRow[];
      const recent = must(await db.from('ssx_animations').select('*').eq('status', 'ready').order('ready_at', { ascending: false }).limit(20), 'recent') as AnimRow[];
      const avatars = must(await db.from('ssx_avatars').select('id, user_id, image_path, height_m, created_at').order('created_at', { ascending: false }).limit(40), 'avatars') as AvatarRow[];
      const byId = new Map(avatars.map((a) => [a.id, a]));
      for (const id of new Set([...open, ...recent].map((r) => r.avatar_id).filter((x): x is string => !!x && !byId.has(x)))) {
        const a = await avatar(id);
        if (a) byId.set(a.id, a);
      }
      const who = await names([...new Set([...open, ...recent, ...avatars].map((r) => r.user_id))]);
      const row = async (r: AnimRow) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        status: r.status,
        price: r.price,
        due_at: r.due_at,
        created_at: r.created_at,
        ready_at: r.ready_at,
        player: who.get(r.user_id) ?? 'player',
        avatar_id: r.avatar_id,
        thumb: await thumb(r.avatar_id ? byId.get(r.avatar_id)?.image_path : null),
      });
      return res.status(200).json({
        refunded: refunded.length,
        email,
        open: await Promise.all(open.map(row)),
        recent: await Promise.all(recent.map(row)),
        avatars: await Promise.all(
          avatars.map(async (a) => ({ id: a.id, player: who.get(a.user_id) ?? 'player', height_m: Number(a.height_m ?? 1.8), thumb: await thumb(a.image_path) })),
        ),
      });
    }

    const av = await avatar(body.avatar_id);
    if (!av) return res.status(400).json({ error: 'pick an avatar' });

    if (body.action === 'upload_url') {
      return res.status(200).json(await uploadSlot(`${av.user_id}/animations/${randomUUID()}.png`));
    }

    const kind = KINDS.includes(body.kind as SheetKind) ? (body.kind as SheetKind) : null;
    if (!kind) return res.status(400).json({ error: 'pick idle, walk or custom' });
    if (!sheetPathOk(body.path, av.user_id)) return res.status(400).json({ error: 'upload the sheet first' });
    const png = await readFile(body.path);
    const report = await inspectSheet(png, kind, Number(av.height_m ?? 1.8), { cols: body.cols, rows: body.rows, fps: body.fps });

    if (body.action === 'inspect') {
      return res.status(200).json({ report, preview: report.ok ? await signedUrl(body.path) : null, config: animationConfig() });
    }

    if (body.action === 'publish') {
      if (!report.ok) return res.status(400).json({ error: report.errors[0] ?? 'the sheet did not pass', report });
      // the light copy first: if it fails the room falls back to the original, so it is only logged
      try {
        const half = await halfSheet(png, report.cols, report.rows);
        await upload(halfPath(body.path), half.webp, 'image/webp');
      } catch (err) {
        console.error('[admin] half-size sheet failed:', err instanceof Error ? err.message : 'unknown');
      }
      const fields = {
        sheet_path: body.path,
        cols: report.cols,
        rows: report.rows,
        fps: report.fps,
        fit: report.fit,
        status: 'ready',
        ready_at: now.toISOString(),
        announced_at: null,
      };
      let saved: AnimRow;
      if (typeof body.request_id === 'string' && UUID.test(body.request_id)) {
        const rows = must(
          await db.from('ssx_animations').update(fields).eq('id', body.request_id).eq('avatar_id', av.id).neq('status', 'ready').select('*'),
          'publish request',
        ) as AnimRow[];
        if (!rows.length) return res.status(409).json({ error: 'that request is gone or already live' });
        saved = rows[0];
      } else {
        const name = kind === 'custom' && typeof body.name === 'string' ? body.name.trim().toLowerCase().slice(0, 40) : null;
        saved = must(
          await db.from('ssx_animations').insert({ ...fields, user_id: av.user_id, avatar_id: av.id, kind, name, price: 0 }).select('*').single(),
          'publish sheet',
        ) as AnimRow;
      }
      return res.status(200).json({ animation: { id: saved.id, kind: saved.kind, status: saved.status }, report });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    if (err instanceof ToolError) return res.status(err.status).json({ error: err.message });
    console.error('[admin] failed:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ error: 'something broke. try again.' });
  }
}
