import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import {
  bestMatch,
  clampSize,
  fits,
  footprintTiles,
  nameKey,
  nextRotation,
  stackLabel,
  type Look,
  type ObjectFunction,
  type Size3,
  type Starter,
  type Surface,
} from '../../../shared/objects.js';
import type { Room } from '../../../shared/room.js';
import { tileKey, type Tile } from '../../../shared/walk.js';
import { admin, must, walletTotal } from '../http.js';
import {
  charge,
  failJob,
  finishedPrediction,
  jobAge,
  MAX_JOB_MINUTES,
  signedUrl,
  ToolError,
  updateJob,
  upload,
  type JobRow,
} from '../jobs.js';
import { playerInput, runAgent } from '../llm.js';
import { download, startPrediction } from '../replicate.js';
import { loadRules } from '../rules.js';
import type { ModelRef } from './avatarConfig.js';
import { loadRoom } from './editWalls.js';

// Tool: makeObject (brief 03f). Turns a request, a photo, a finished quest or a memory entry into
// an object in the room:
//   1. the object agent names it and gives its real size (agent/object-prompt.md)
//   2. a typed or rewarded request reuses a shared library object with a close name; otherwise
//      Nano Banana draws it from our camera (or a clean photo goes straight on), then the cutout
//   3. a library row, then a room row (or the reward box it was made for)
// Async like the avatar: each client poll moves the job one step. Player requests are one job at
// a time (kind 'object'); each reward box has its own job (kind 'object_box:<room object id>').

export interface ObjectConfig {
  generate: ModelRef & { prompt: string; photo_subject: string };
  cutout: ModelRef & { image_field: string };
  trim_alpha_threshold: number;
  name_max_chars: number;
  prompt_max_chars: number;
  size_limits_m: { min: number; max: number };
  reuse: { similarity: number };
  stale_seconds: number;
  starters: { list: Starter[] };
}

let config: ObjectConfig | null = null;
export function objectConfig(): ObjectConfig {
  config ??= JSON.parse(readFileSync(join(process.cwd(), 'config', 'objects.json'), 'utf8')) as ObjectConfig;
  return config;
}

export const KIND = 'object';
export const boxKind = (roomObjectId: string) => `object_box:${roomObjectId}`;
export const itemPrice = () => loadRules().costs.item ?? 0;

export type Reality = 'real' | 'imagined';

// 03y3: only a photo taken in the app just now (`[ take one now ]`, file under 2 minutes old) makes
// a real object. A library photo, typed words, a reward or a memory entry make an imagined one.
export const realityOf = (photoPath: string | null | undefined, live: boolean): Reality => (photoPath && live ? 'real' : 'imagined');

export type ObjectInput = {
  request?: string; // what the player typed (floor tile, or the input text with a photo)
  reward?: string; // the finished main quest's title
  memory?: string; // a possessions entry: title and body
  photo_path?: string;
  live: boolean; // the photo was taken in the moment
  reality: Reality;
  cost: number;
  room_object_id?: string; // the reward box this object is for
  tile?: Tile | null; // where to put it; null = the client sets it down near the avatar
  mission_id?: string | null;
  memory_id?: string | null;
  source_dump_id?: string | null;
  starter_key?: string; // 03y3: an admin's [ make picture ] for a starter object, no placement
};

type ObjectJob = JobRow<
  ObjectInput,
  { name?: string; size?: Size3; clean?: boolean; generate_id?: string; cutout_id?: string; surface?: Surface; top_m?: number | null },
  { room_object_id?: string; object_id?: string; reused?: boolean }
>;

export interface ObjectJobView {
  id: string;
  status: ObjectJob['status'];
  step: string;
  error?: string;
  room_object_id?: string;
}

// The object agent's answer.
export const Named = z.object({
  name: z.string(),
  real_size_m: z.array(z.number()),
  clean_photo: z.boolean(),
  surface: z.enum(['stable', 'top']), // 03y3 3c: the hidden stack label
  top_m: z.number().nullable(),
});
export type Named = z.infer<typeof Named>;

const line = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

// What happens after naming, decided in code: reuse a shared object, put a clean photo straight on,
// or draw it. Player photos are never matched to someone else's object.
export type Plan = { kind: 'reuse'; objectId: string } | { kind: 'cutout' } | { kind: 'generate' };
export function planObject(named: { name: string; clean_photo: boolean }, hasPhoto: boolean, library: { id: string; name: string }[], threshold: number): Plan {
  if (!hasPhoto) {
    const match = bestMatch(named.name, library, threshold);
    if (match) return { kind: 'reuse', objectId: match.id };
    return { kind: 'generate' };
  }
  return named.clean_photo ? { kind: 'cutout' } : { kind: 'generate' };
}

// --- starting a job ---------------------------------------------------------------------------

async function insertObjectJob(userId: string, kind: string, input: ObjectInput, busy: string): Promise<string> {
  const inserted = await admin().from('ssx_jobs').insert({ user_id: userId, kind, step: 'naming', input }).select('id').single();
  if (inserted.error) {
    if (inserted.error.code === '23505') throw new ToolError(busy, 409);
    throw new Error(`insert job: ${inserted.error.message}`);
  }
  return (inserted.data as { id: string }).id;
}

// A paid object: from a floor tile (typed or a photo), an input photo, or a memory entry.
export async function makeObject(args: {
  userId: string;
  request?: string;
  memory?: string;
  photoPath?: string;
  live?: boolean;
  reality: Reality;
  tile?: Tile | null;
  memoryId?: string | null;
  sourceDumpId?: string | null;
}): Promise<{ jobId: string; cost: number }> {
  const cfg = objectConfig();
  const request = line(args.request, cfg.prompt_max_chars + 1);
  const memory = line(args.memory, 400);
  if (!request && !memory && !args.photoPath) throw new ToolError('add a photo or describe it');
  if (request.length > cfg.prompt_max_chars) throw new ToolError(`keep it under ${cfg.prompt_max_chars} characters`);

  const cost = itemPrice();
  if (cost > 0 && (await walletTotal(args.userId)) < cost) throw new ToolError(`not enough cubes. this costs ${cost}`, 402);

  const input: ObjectInput = {
    ...(request ? { request } : {}),
    ...(memory ? { memory } : {}),
    ...(args.photoPath ? { photo_path: args.photoPath } : {}),
    live: !!args.photoPath && args.live === true,
    reality: args.reality,
    cost,
    tile: args.tile ?? null,
    memory_id: args.memoryId ?? null,
    source_dump_id: args.sourceDumpId ?? null,
  };
  const jobId = await insertObjectJob(args.userId, KIND, input, 'already making an object. hang on.');
  return { jobId, cost };
}

// A finished main quest drops a box: the box row now (no tile yet: the client sets it down near
// the avatar), the object made meanwhile, free. One box per quest (unique index).
export async function dropRewardBox(userId: string, mission: { id: string; title: string }): Promise<string | null> {
  const db = admin();
  const row = await db
    .from('ssx_room_objects')
    .insert({ user_id: userId, state: 'boxed', reality: 'imagined', mission_id: mission.id, tile_x: null, tile_y: null })
    .select('id')
    .single();
  if (row.error) {
    if (row.error.code === '23505') return null; // already has its box
    throw new Error(`reward box: ${row.error.message}`);
  }
  const roomObjectId = (row.data as { id: string }).id;
  await insertObjectJob(
    userId,
    boxKind(roomObjectId),
    { reward: line(mission.title, 200), live: false, reality: 'imagined', cost: 0, room_object_id: roomObjectId, mission_id: mission.id },
    'already making it',
  );
  return roomObjectId;
}

// Boxes for every main quest in a check's results. Returns how many dropped.
export async function dropRewardBoxes(userId: string, done: { id: string; title: string; kind: string }[]): Promise<number> {
  let n = 0;
  for (const d of done) if (d.kind === 'main' && (await dropRewardBox(userId, d))) n++;
  return n;
}

// --- advancing a job --------------------------------------------------------------------------

async function loadObjectJob(userId: string, jobId: string): Promise<ObjectJob> {
  const job = must(
    await admin().from('ssx_jobs').select('*').eq('id', jobId).eq('user_id', userId).like('kind', 'object%').maybeSingle(),
    'load object job',
  ) as ObjectJob | null;
  if (!job) throw new ToolError('no such job', 404);
  return job;
}

export async function advanceObjectJob(userId: string, jobId: string): Promise<ObjectJobView> {
  let job = await loadObjectJob(userId, jobId);
  if (job.status === 'working') {
    try {
      const { minutes, idleSeconds } = jobAge(job);
      if (minutes > MAX_JOB_MINUTES) throw new Error('job timed out');
      const busy = job.step.endsWith(':busy') || job.step === 'processing';
      if (busy && idleSeconds > objectConfig().stale_seconds) throw new Error(`stuck in ${job.step}`);
      if (job.step === 'naming') await afterNaming(job);
      else if (job.step === 'generating') await afterGenerate(job);
      else if (job.step === 'cutting') await afterCutout(job);
    } catch (err) {
      await failJob(job.id, err, 'object');
    }
    job = await loadObjectJob(userId, jobId);
  }
  const v: ObjectJobView = { id: job.id, status: job.status, step: job.step };
  if (job.status === 'failed') v.error = job.input.cost ? 'that did not work. no cubes spent. try again.' : 'that did not work.';
  const roomObjectId = job.output?.room_object_id ?? job.input.room_object_id;
  if (roomObjectId) v.room_object_id = roomObjectId;
  return v;
}

async function afterNaming(job: ObjectJob) {
  if (!(await updateJob(job.id, { step: 'naming:busy' }, 'naming'))) return;
  const cfg = objectConfig();
  const i = job.input;
  const starter = i.starter_key ? cfg.starters.list.find((s) => s.key === i.starter_key) : undefined;
  if (starter) {
    // a starter's name, size and label come from config: straight to the picture
    const g = cfg.generate;
    const p = await startPrediction(g, { prompt: g.prompt.replace('{subject}', starter.make ?? starter.name) });
    const size = clampSize(starter.size_m, cfg.size_limits_m.min, cfg.size_limits_m.max);
    await updateJob(job.id, { step: 'generating', state: { name: starter.name, size, clean: false, generate_id: p.id } });
    return;
  }
  const photoUrl = i.photo_path ? await signedUrl(i.photo_path) : null;
  const parts = [
    i.request ? playerInput('request', i.request) : '',
    i.reward ? playerInput('reward', i.reward) : '',
    i.memory ? playerInput('memory', i.memory) : '',
    photoUrl ? 'A photo of it comes with this request.' : 'No photo.',
  ].filter(Boolean);
  const named = await runAgent('object', Named, parts.join('\n\n'), 600, photoUrl ? [photoUrl] : []);
  const name = line(named.name, cfg.name_max_chars).toLowerCase() || 'object';
  const size = clampSize(named.real_size_m, cfg.size_limits_m.min, cfg.size_limits_m.max);
  const label = stackLabel(named.surface, size[2], named.top_m);

  const library = must(
    await admin().from('ssx_objects').select('id, name').eq('shared', true).eq('is_active', true).not('ref_image_path', 'is', null).limit(1000),
    'library',
  ) as { id: string; name: string }[];
  const plan = planObject({ name, clean_photo: named.clean_photo }, !!photoUrl, library, cfg.reuse.similarity);
  const state = { name, size, clean: named.clean_photo, ...label };

  if (plan.kind === 'reuse') {
    await updateJob(job.id, { step: 'processing', state });
    const roomObjectId = await place(job, plan.objectId);
    await finish(job, { room_object_id: roomObjectId, object_id: plan.objectId, reused: true });
    return;
  }
  if (plan.kind === 'cutout') {
    const p = await startPrediction(cfg.cutout, { [cfg.cutout.image_field]: photoUrl });
    await updateJob(job.id, { step: 'cutting', state: { ...state, cutout_id: p.id } });
    return;
  }
  const g = cfg.generate;
  const subject = photoUrl ? `${g.photo_subject}: ${name}` : [name, i.request && i.request !== name ? `(${i.request})` : ''].filter(Boolean).join(' ');
  const input: Record<string, unknown> = { prompt: g.prompt.replace('{subject}', subject) };
  if (photoUrl) input.image_input = [photoUrl];
  const p = await startPrediction(g, input);
  await updateJob(job.id, { step: 'generating', state: { ...state, generate_id: p.id } });
}

async function afterGenerate(job: ObjectJob) {
  const url = await finishedPrediction(job.state.generate_id!);
  if (!url || !(await updateJob(job.id, { step: 'generating:busy' }, 'generating'))) return;
  const cfg = objectConfig();
  const p = await startPrediction(cfg.cutout, { [cfg.cutout.image_field]: url });
  await updateJob(job.id, { step: 'cutting', state: { ...job.state, cutout_id: p.id } });
}

async function afterCutout(job: ObjectJob) {
  const url = await finishedPrediction(job.state.cutout_id!);
  if (!url || !(await updateJob(job.id, { step: 'processing' }, 'cutting'))) return;
  const cfg = objectConfig();
  const picture = await download(url);
  const { png, aspect } = await trimCutout(picture.bytes, cfg.trim_alpha_threshold);

  if (job.input.starter_key) {
    const path = `_library/objects/starter_${job.input.starter_key}_${randomUUID().slice(0, 8)}.png`;
    await upload(path, png, 'image/png');
    must(await admin().from('ssx_objects').update({ ref_image_path: path, ref_aspect: aspect }).eq('id', `starter_${job.input.starter_key}`), 'starter picture');
    await updateJob(job.id, { status: 'done', step: 'done', output: { object_id: `starter_${job.input.starter_key}` } });
    return;
  }

  // shared objects live in one library folder; a player's own photo stays in their folder
  const shared = !job.input.photo_path;
  const id = `obj_${randomUUID()}`;
  const path = shared ? `_library/objects/${id}.png` : `${job.user_id}/objects/${id}.png`;
  await upload(path, png, 'image/png');
  const name = job.state.name ?? 'object';
  must(
    await admin()
      .from('ssx_objects')
      .insert({
        id,
        name,
        name_key: nameKey(name),
        category: job.input.reward ? 'reward' : null,
        real_size_m: job.state.size ?? [0.5, 0.5, 0.5],
        footprint_w: (job.state.size ?? [0.5])[0],
        footprint_d: (job.state.size ?? [0.5, 0.5])[1],
        height_m: (job.state.size ?? [0.5, 0.5, 0.5])[2],
        ref_image_path: path,
        ref_aspect: aspect,
        source: job.input.photo_path && job.state.clean ? 'upload' : 'generated',
        surface: job.state.surface ?? 'top',
        top_m: job.state.top_m ?? null,
        created_by: job.user_id,
        prompt: job.input.request ?? job.input.reward ?? job.input.memory ?? null,
        shared,
      }),
    'insert library object',
  );
  const roomObjectId = await place(job, id);
  await finish(job, { room_object_id: roomObjectId, object_id: id, reused: false });
}

async function finish(job: ObjectJob, output: ObjectJob['output']) {
  // charged only once the thing exists
  await charge(job.user_id, job.input.cost, 'item', loadRules().rules_version);
  await updateJob(job.id, { status: 'done', step: 'done', output });
}

// The box it was made for, or a new placement. A tile that is no longer free is dropped: the
// client sets the object down near the avatar instead.
async function place(job: ObjectJob, objectId: string): Promise<string> {
  const db = admin();
  const i = job.input;
  if (i.room_object_id) {
    must(
      await db.from('ssx_room_objects').update({ object_id: objectId }).eq('id', i.room_object_id).eq('user_id', job.user_id),
      'fill reward box',
    );
    return i.room_object_id;
  }
  let tile = i.tile ?? null;
  if (tile) {
    const size = (await objectSizes([objectId])).get(objectId) ?? [0.5, 0.5, 0.5];
    if (!(await tilesFree(job.user_id, tile, size, 0, null))) tile = null;
  }
  const row = must(
    await db
      .from('ssx_room_objects')
      .insert({
        user_id: job.user_id,
        object_id: objectId,
        state: 'placed',
        tile_x: tile?.[0] ?? null,
        tile_y: tile?.[1] ?? null,
        rotation: 0,
        reality: i.reality,
        verified: i.reality === 'real' && !!i.photo_path && i.live,
        memory_id: i.memory_id ?? null,
        source_dump_id: i.source_dump_id ?? null,
        placed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
    'place object',
  ) as { id: string };
  return row.id;
}

// Crops the cutout to what is opaque and reports its aspect (width / height).
export async function trimCutout(bytes: Buffer, threshold: number): Promise<{ png: Buffer; aspect: number }> {
  const img = sharp(bytes).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  let [x0, y0, x1, y1] = [info.width, info.height, -1, -1];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error('cutout is empty');
  const pad = 4;
  const left = Math.max(0, x0 - pad);
  const top = Math.max(0, y0 - pad);
  const width = Math.min(info.width, x1 + pad + 1) - left;
  const height = Math.min(info.height, y1 + pad + 1) - top;
  const png = await sharp(bytes).ensureAlpha().extract({ left, top, width, height }).png().toBuffer();
  return { png, aspect: width / height };
}

// --- the room's objects -----------------------------------------------------------------------

interface PlacementRow {
  id: string;
  object_id: string | null;
  tile_x: number | null;
  tile_y: number | null;
  rotation: number;
  state: 'boxed' | 'placed' | 'stored';
  reality: Reality;
  verified: boolean;
  mission_id: string | null;
  memory_id: string | null;
  source_dump_id: string | null;
  created_at: string;
}

interface LibraryRow {
  id: string;
  name: string;
  real_size_m: number[] | null;
  ref_image_path: string | null;
  ref_aspect: number | null;
  source: string;
  function: ObjectFunction | null;
  surface: Surface;
}

const PLACEMENT = 'id, object_id, tile_x, tile_y, rotation, state, reality, verified, mission_id, memory_id, source_dump_id, created_at';

export async function objectSizes(ids: string[]): Promise<Map<string, Size3>> {
  if (!ids.length) return new Map();
  const rows = must(await admin().from('ssx_objects').select('id, real_size_m').in('id', ids), 'object sizes') as { id: string; real_size_m: number[] | null }[];
  return new Map(rows.map((r) => [r.id, (r.real_size_m?.length === 3 ? r.real_size_m.map(Number) : [0.5, 0.5, 0.5]) as Size3]));
}

// The tiles under every object on the floor except `skip`, and the room's walls.
async function occupied(userId: string, skip: string | null): Promise<{ taken: Set<string>; room: Room }> {
  const rows = must(
    await admin().from('ssx_room_objects').select(PLACEMENT).eq('user_id', userId).in('state', ['placed', 'boxed']).not('tile_x', 'is', null),
    'placements',
  ) as PlacementRow[];
  const sizes = await objectSizes(rows.map((r) => r.object_id).filter((x): x is string => !!x));
  const taken = new Set<string>();
  for (const r of rows) {
    if (r.id === skip) continue;
    const size = r.object_id ? sizes.get(r.object_id) ?? [0.5, 0.5, 0.5] : ([0.5, 0.5, 0.5] as Size3);
    for (const t of footprintTiles([r.tile_x!, r.tile_y!], size, r.rotation)) taken.add(tileKey(t));
  }
  return { taken, room: await loadRoom(userId) };
}

export { fits }; // shared/objects.ts: the client picks drop tiles with the same rule


export async function tilesFree(userId: string, tile: Tile, size: Size3, rotation: number, skip: string | null): Promise<boolean> {
  const { taken, room } = await occupied(userId, skip);
  const [width, depth] = roomSize();
  return fits(footprintTiles(tile, size, rotation), width, depth, taken, room.walls.map((w) => w.edge));
}

let roomSizeCache: [number, number] | null = null;
function roomSize(): [number, number] {
  roomSizeCache ??= JSON.parse(readFileSync(join(process.cwd(), 'config', 'camera.json'), 'utf8')).room.size_m as [number, number];
  return roomSizeCache;
}

export interface PlacedObject {
  id: string;
  state: PlacementRow['state'];
  tile: Tile | null;
  rotation: number;
  reality: Reality;
  verified: boolean;
  mission_id: string | null;
  memory_id: string | null;
  source_dump_id: string | null;
  created_at: string;
  object: { id: string; name: string; size: Size3; aspect: number; url: string; source: string; look: Look; function: ObjectFunction | null; surface: Surface; color?: string } | null;
}

export interface ObjectsView {
  objects: PlacedObject[];
  jobs: { id: string; step: string; room_object_id: string | null }[];
}

// Everything the client draws, with signed picture urls (library pictures are not in the
// player's folder, so the client cannot sign them itself).
export async function listObjects(userId: string): Promise<ObjectsView> {
  const db = admin();
  const rows = must(await db.from('ssx_room_objects').select(PLACEMENT).eq('user_id', userId).eq('space', 'home').order('created_at'), 'room objects') as PlacementRow[];
  const ids = [...new Set(rows.map((r) => r.object_id).filter((x): x is string => !!x))];
  const lib = ids.length
    ? (must(await db.from('ssx_objects').select('id, name, real_size_m, ref_image_path, ref_aspect, source, function, surface').in('id', ids), 'library') as LibraryRow[])
    : [];
  // a starter without a generated picture shows its repo picture (03y3)
  const starters = new Map(objectConfig().starters.list.map((s) => [`starter_${s.key}`, s]));
  const urls = new Map(
    await Promise.all(
      lib
        .filter((o) => o.ref_image_path || starters.has(o.id))
        .map(async (o) => [o.id, o.ref_image_path ? await signedUrl(o.ref_image_path) : starters.get(o.id)!.picture] as const),
    ),
  );
  const byId = new Map(lib.map((o) => [o.id, o]));
  const jobs = must(
    await db.from('ssx_jobs').select('id, step, input').eq('user_id', userId).eq('status', 'working').like('kind', 'object%'),
    'object jobs',
  ) as { id: string; step: string; input: ObjectInput }[];
  return {
    objects: rows.map((r) => {
      const o = r.object_id ? byId.get(r.object_id) : undefined;
      return {
        id: r.id,
        state: r.state,
        tile: r.tile_x === null || r.tile_y === null ? null : [r.tile_x, r.tile_y],
        rotation: r.rotation,
        reality: r.reality,
        verified: r.verified,
        mission_id: r.mission_id,
        memory_id: r.memory_id,
        source_dump_id: r.source_dump_id,
        created_at: r.created_at,
        object:
          o && urls.get(o.id)
            ? {
                id: o.id,
                name: o.name,
                size: (o.real_size_m?.length === 3 ? o.real_size_m.map(Number) : [0.5, 0.5, 0.5]) as Size3,
                aspect: Number(o.ref_aspect) || starters.get(o.id)?.aspect || 1,
                url: urls.get(o.id)!,
                source: o.source,
                // a drawn starter keeps its look even after a picture is made for the belt
                look: starters.get(o.id)?.look ?? 'card',
                function: o.function ?? null,
                surface: o.surface ?? 'top',
                ...(starters.get(o.id)?.color ? { color: starters.get(o.id)!.color } : {}),
              }
            : null,
      };
    }),
    jobs: jobs.map((j) => ({ id: j.id, step: j.step, room_object_id: j.input.room_object_id ?? null })),
  };
}

// --- the object panel's actions ---------------------------------------------------------------

export type ObjectAction = 'drop' | 'move' | 'rotate' | 'store' | 'place' | 'remove' | 'open';

export async function objectAction(userId: string, id: string, action: ObjectAction, tile: Tile | null): Promise<{ ok: true; waiting?: boolean }> {
  const db = admin();
  const row = must(await db.from('ssx_room_objects').select(PLACEMENT).eq('id', id).eq('user_id', userId).maybeSingle(), 'room object') as PlacementRow | null;
  if (!row) throw new ToolError('no such object', 404);
  const size = row.object_id ? (await objectSizes([row.object_id])).get(row.object_id) ?? ([0.5, 0.5, 0.5] as Size3) : ([0.5, 0.5, 0.5] as Size3);
  const update = (fields: Record<string, unknown>) =>
    db.from('ssx_room_objects').update(fields).eq('id', id).eq('user_id', userId).then((r) => must(r, `object ${action}`));

  switch (action) {
    case 'drop':
    case 'move':
    case 'place': {
      // place without a tile: out of my stuff, and the client sets it down near the avatar
      if (action === 'place' && !tile && row.state === 'stored') {
        await update({ state: 'placed', tile_x: null, tile_y: null, placed_at: new Date().toISOString() });
        return { ok: true };
      }
      if (!tile) throw new ToolError('pick a tile');
      if (action === 'drop' && row.tile_x !== null) return { ok: true }; // already set down
      if (action === 'place' && row.state !== 'stored') throw new ToolError('it is already out');
      if (action === 'move' && row.state === 'stored') throw new ToolError('place it first');
      if (!(await tilesFree(userId, tile, size, row.rotation, id))) throw new ToolError('no room there');
      await update({ tile_x: tile[0], tile_y: tile[1], ...(action === 'place' ? { state: 'placed', placed_at: new Date().toISOString() } : {}) });
      return { ok: true };
    }
    case 'rotate': {
      if (row.state !== 'placed' || row.tile_x === null) throw new ToolError('place it first');
      const next = nextRotation(row.rotation);
      if (!(await tilesFree(userId, [row.tile_x, row.tile_y!], size, next, id))) throw new ToolError('no room to turn it');
      await update({ rotation: next });
      return { ok: true };
    }
    case 'store': {
      if (row.state !== 'placed') throw new ToolError('it is not out');
      await update({ state: 'stored', tile_x: null, tile_y: null });
      return { ok: true };
    }
    case 'remove': {
      if (row.state === 'boxed') throw new ToolError('open it first');
      must(await db.from('ssx_room_objects').delete().eq('id', id).eq('user_id', userId), 'remove object');
      return { ok: true };
    }
    case 'open': {
      if (row.state !== 'boxed') return { ok: true };
      if (!row.object_id) return { ok: true, waiting: true }; // still being made: the box stays shut
      await update({ state: 'placed', placed_at: new Date().toISOString() });
      return { ok: true };
    }
  }
}

// --- from memory (03f way 4) ------------------------------------------------------------------

// A possessions entry: back out of my stuff if it was made before, already out, or made now.
export async function placeFromMemory(userId: string, memoryId: string): Promise<{ jobId?: string; cost?: number; roomObjectId?: string }> {
  const db = admin();
  const entry = must(await db.from('ssx_memory').select('id, block, title, body').eq('id', memoryId).eq('user_id', userId).maybeSingle(), 'memory entry') as
    | { id: string; block: string; title: string; body: string }
    | null;
  if (!entry) throw new ToolError('no such entry', 404);
  if (entry.block !== 'possessions') throw new ToolError('only things you own can be placed');
  const existing = must(await db.from('ssx_room_objects').select('id, state').eq('user_id', userId).eq('memory_id', memoryId).limit(1), 'linked object') as {
    id: string;
    state: string;
  }[];
  if (existing[0]) {
    if (existing[0].state === 'stored') await db.from('ssx_room_objects').update({ state: 'placed', tile_x: null, tile_y: null }).eq('id', existing[0].id).eq('user_id', userId);
    return { roomObjectId: existing[0].id };
  }
  // no photo, so imagined (03y3): only a live photo makes a real object
  const { jobId, cost } = await makeObject({ userId, memory: [entry.title, entry.body].filter(Boolean).join(': '), reality: 'imagined', memoryId });
  return { jobId, cost };
}
