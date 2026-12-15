import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Tile } from '../shared/walk.js';
import { admin, must, requireUser } from './_lib/http.js';
import { ToolError, uploadSlot } from './_lib/jobs.js';
import {
  advanceObjectJob,
  itemPrice,
  listObjects,
  makeObject,
  objectAction,
  placeFromMemory,
  type ObjectAction,
  realityOf,
} from './_lib/tools/makeObject.js';
import { giveStarters, placeStarter } from './_lib/tools/starters.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO = /^[0-9a-f-]{36}\/(object|dump)-photos\/[0-9a-f-]{36}\.jpg$/i;
const ACTIONS: ObjectAction[] = ['drop', 'move', 'rotate', 'store', 'place', 'remove', 'open'];

function readTile(v: unknown): Tile | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [i, j] = v.map(Number);
  return Number.isInteger(i) && Number.isInteger(j) && i >= 0 && j >= 0 && i < 64 && j < 64 ? [i, j] : null;
}

// Objects (brief 03f). One function for the whole flow:
//   list        {}                                   -> { objects, jobs } with signed pictures
//   prepare     {}                                   -> an upload slot for an object photo + the price
//   make        { prompt?, photo_path?, live?, tile? } -> { job_id, cost }  from a floor tile
//   from_dump   { dump_id }                          -> { job_id, cost }  the photo that came with an input
//   from_memory { memory_id }                        -> { job_id, cost } | { room_object_id }  a possessions entry
//   status      { job_id }                           -> the job, advanced one step
//   act         { id, do, tile? }                    -> drop | move | rotate | store | place | remove | open
//   starter     { key, tile }                        -> { room_object_id }  a free starter from the belt (03y3)
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;

    switch (body.action) {
      case 'list':
        // the defaults every player gets once (03y3): a failure here never hides the room
        await giveStarters(userId).catch((err) => {
          if ((err as { code?: string }).code === '42703' || (err as { code?: string }).code === 'PGRST204') throw err;
          console.error('[objects] starters failed:', err instanceof Error ? err.message.slice(0, 200) : 'unknown');
        });
        return res.status(200).json(await listObjects(userId));

      case 'starter':
        return res.status(200).json(await placeStarter(userId, body.key, readTile(body.tile)));

      case 'prepare': {
        const slot = await uploadSlot(`${userId}/object-photos/${randomUUID()}.jpg`);
        return res.status(200).json({ ...slot, cost: itemPrice() });
      }

      case 'make': {
        let photoPath: string | undefined;
        if (body.photo_path !== undefined) {
          if (typeof body.photo_path !== 'string' || !PHOTO.test(body.photo_path) || !body.photo_path.startsWith(`${userId}/`)) {
            return res.status(400).json({ error: 'bad photo' });
          }
          photoPath = body.photo_path;
        }
        const { jobId, cost } = await makeObject({
          userId,
          request: typeof body.prompt === 'string' ? body.prompt : undefined,
          photoPath,
          live: body.live === true,
          reality: realityOf(photoPath, body.live === true),
          tile: readTile(body.tile),
        });
        return res.status(200).json({ job_id: jobId, cost });
      }

      case 'from_dump': {
        if (typeof body.dump_id !== 'string' || !UUID.test(body.dump_id)) return res.status(400).json({ error: 'bad input id' });
        const dump = must(
          await admin().from('ssx_dumps').select('id, raw_text, media_path, client_meta').eq('id', body.dump_id).eq('user_id', userId).maybeSingle(),
          'dump',
        ) as { id: string; raw_text: string; media_path: string | null; client_meta: { live_photo?: boolean } | null } | null;
        if (!dump?.media_path) return res.status(404).json({ error: 'no photo with that input' });
        const { jobId, cost } = await makeObject({
          userId,
          request: dump.raw_text.slice(0, 200),
          photoPath: dump.media_path,
          live: dump.client_meta?.live_photo === true,
          reality: realityOf(dump.media_path, dump.client_meta?.live_photo === true),
          sourceDumpId: dump.id,
        });
        return res.status(200).json({ job_id: jobId, cost });
      }

      case 'from_memory': {
        if (typeof body.memory_id !== 'string' || !UUID.test(body.memory_id)) return res.status(400).json({ error: 'bad entry id' });
        const r = await placeFromMemory(userId, body.memory_id);
        return res.status(200).json(r.jobId ? { job_id: r.jobId, cost: r.cost } : { room_object_id: r.roomObjectId });
      }

      case 'status': {
        if (typeof body.job_id !== 'string' || !UUID.test(body.job_id)) return res.status(400).json({ error: 'bad job id' });
        return res.status(200).json(await advanceObjectJob(userId, body.job_id));
      }

      case 'act': {
        if (typeof body.id !== 'string' || !UUID.test(body.id)) return res.status(400).json({ error: 'bad object id' });
        if (!ACTIONS.includes(body.do as ObjectAction)) return res.status(400).json({ error: 'unknown object action' });
        return res.status(200).json(await objectAction(userId, body.id, body.do as ObjectAction, readTile(body.tile)));
      }

      default:
        return res.status(400).json({ error: 'unknown action' });
    }
  } catch (err) {
    if (err instanceof ToolError) return res.status(err.status).json({ error: err.message });
    const code = (err as { code?: string }).code;
    const msg = err instanceof Error ? err.message : '';
    // before the 03f migration the new columns are missing: say so plainly instead of a 500
    if (code === '42703' || code === 'PGRST204' || /column .* does not exist/.test(msg)) {
      return res.status(503).json({ error: 'objects are not switched on yet' });
    }
    console.error('[objects] failed:', msg.slice(0, 300) || 'unknown');
    return res.status(500).json({ error: 'something broke. try again.' });
  }
}
