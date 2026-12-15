import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { HEIGHT_RANGE_M } from '../../../shared/height.js';
import { admin, must, walletTotal } from '../http.js';
import {
  BUCKET,
  charge,
  failJob,
  finishedPrediction,
  insertJob,
  jobAge,
  loadJob,
  MAX_JOB_MINUTES,
  readFile,
  signedUrl,
  ToolError,
  updateJob,
  upload,
  type JobRow,
} from '../jobs.js';
import { download, startPrediction } from '../replicate.js';
import { loadRules } from '../rules.js';
import { avatarConfig } from './avatarConfig.js';
import { normalizeAvatar } from './normalizeAvatar.js';

// The avatar maker as plain functions. /api/avatar calls them for the player; the agent can call
// the same ones later. Generation is async: createAvatar starts a job, advanceAvatarJob moves it
// one step each time the client polls, so no call runs long.

export { BUCKET, signedUrl, ToolError as AvatarError };
const KIND = 'avatar';

type AvatarJob = JobRow<
  {
    height_m: number;
    cost: number;
    photo_paths?: string[];
    previous_avatar_id: string | null;
    verified?: boolean; // 03d2: made from photos taken in the moment
    parent_id?: string | null; // 03d2: an outfit change of this avatar
    back_of?: string; // 03d3: upgrade skin level 1, the back view of this avatar
  },
  { generate_id?: string; cutout_id?: string; raw_path?: string },
  { avatar_id?: string; animation_id?: string }
>;

export interface JobView {
  id: string;
  status: AvatarJob['status'];
  step: string;
  error?: string;
  avatar?: { id: string; url: string; height_m: number };
}

// First avatar is free, every one after costs `costs.avatar_change`.
export async function avatarPrice(userId: string): Promise<{ cost: number; free: boolean }> {
  const { count, error } = await admin().from('ssx_avatars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  if (error) throw new Error(`avatar count: ${error.message}`);
  const free = (count ?? 0) === 0;
  return { free, cost: free ? 0 : loadRules().costs.avatar_change };
}

// The camera guides go to storage once so Replicate can fetch them.
const guideCache = new Map<string, string>();
async function guideUrl(file: string): Promise<string> {
  const path = `_refs/${basename(file)}`;
  if (!guideCache.has(path)) {
    const exists = await admin().storage.from(BUCKET).createSignedUrl(path, 60);
    if (exists.error) await upload(path, readFileSync(join(process.cwd(), file)), 'image/png');
    guideCache.set(path, path);
  }
  return signedUrl(path);
}
const guideUrls = () => Promise.all(avatarConfig().generate.guides.map(guideUrl));

// Upgrade skin level 1 (03d3): on only when the config says so and the back-view template from
// the reference rig is in the repo.
export function backViewReady(): boolean {
  const b = avatarConfig().upgrade?.back;
  return !!b?.enabled && existsSync(join(process.cwd(), b.template));
}

// A skin's back view is an animation row (kind custom, name back): one frame, counted in its level.
export const BACK_NAME = 'back';

export async function createBackView(args: { userId: string; avatarId: string }): Promise<{ jobId: string; cost: number }> {
  const { userId, avatarId } = args;
  if (!backViewReady()) throw new ToolError('the back view is not switched on yet', 409);
  const db = admin();
  const base = must(
    await db.from('ssx_avatars').select('id, image_path, raw_path, height_m').eq('id', avatarId).eq('user_id', userId).maybeSingle(),
    'avatar',
  ) as { id: string; image_path: string; raw_path: string | null; height_m: number | null } | null;
  if (!base) throw new ToolError('no such avatar', 404);
  const had = must(
    await db.from('ssx_animations').select('id').eq('user_id', userId).eq('avatar_id', avatarId).eq('kind', 'custom').eq('name', BACK_NAME).eq('status', 'ready').limit(1),
    'back view',
  ) as unknown[];
  if (had.length) throw new ToolError('this skin has its back view already', 409);

  const cost = loadRules().costs.skin_level_1 ?? 0;
  if (cost > 0 && (await walletTotal(userId)) < cost) throw new ToolError(`not enough cubes. this costs ${cost}`, 402);

  const jobId = await insertJob(
    userId,
    KIND,
    'generating',
    { height_m: Number(base.height_m ?? 1.8), cost, previous_avatar_id: avatarId, back_of: avatarId },
    'already making one. hang on.',
  );
  try {
    const b = avatarConfig().upgrade.back;
    // the raw generation has the plain gray background the model expects; the cutout is the fallback
    const front = await signedUrl(base.raw_path ?? base.image_path);
    const prediction = await startPrediction(avatarConfig().generate, { prompt: b.prompt, image_input: [await guideUrl(b.template), front] });
    await updateJob(jobId, { state: { generate_id: prediction.id } });
  } catch (err) {
    await failJob(jobId, err, KIND);
    throw err;
  }
  return { jobId, cost };
}

// Columns added by the 03d2 migration. Until it is applied, writes leave them out instead of failing.
const NEW_AVATAR_COLUMNS = ['verified', 'parent_id'];
const NEW_PROFILE_COLUMNS = ['active_preset'];
const missingColumn = (e: { message: string; code?: string } | null) =>
  !!e && (e.code === 'PGRST204' || e.code === '42703' || /column .* (does not exist|schema cache)/i.test(e.message));

async function withoutNewColumns(
  write: (row: Record<string, unknown>) => PromiseLike<{ error: { message: string; code?: string } | null }>,
  row: Record<string, unknown>,
  added: string[],
  what: string,
) {
  let { error } = await write(row);
  if (missingColumn(error)) ({ error } = await write(Object.fromEntries(Object.entries(row).filter(([k]) => !added.includes(k)))));
  if (error) throw new Error(`${what}: ${error.message}`);
}

// Who stands in the room: one of your avatars, or a preset (which wins while it is set).
async function setActive(userId: string, choice: { avatarId: string } | { preset: string }) {
  const row: Record<string, unknown> =
    'avatarId' in choice ? { user_id: userId, active_avatar_id: choice.avatarId, active_preset: null } : { user_id: userId, active_preset: choice.preset };
  if ('preset' in choice) {
    const { error } = await admin().from('ssx_profiles').upsert(row);
    if (missingColumn(error)) throw new ToolError('presets need an update first. try again later.', 409);
    if (error) throw new Error(`set preset: ${error.message}`);
    return;
  }
  await withoutNewColumns((r) => admin().from('ssx_profiles').upsert(r), row, NEW_PROFILE_COLUMNS, 'set active avatar');
}

// Switching is free (03d2): any of your own avatars, or any preset from config/avatar.json.
export async function useAvatar(userId: string, choice: { avatarId: string } | { preset: string }) {
  if ('preset' in choice) {
    if (!avatarConfig().presets.files.includes(choice.preset)) throw new ToolError('no such avatar', 404);
    return setActive(userId, choice);
  }
  const row = must(
    await admin().from('ssx_avatars').select('id').eq('id', choice.avatarId).eq('user_id', userId).maybeSingle(),
    'avatar',
  ) as { id: string } | null;
  if (!row) throw new ToolError('no such avatar', 404);
  return setActive(userId, choice);
}

export function checkHeight(heightM: number) {
  const { min, max } = HEIGHT_RANGE_M;
  if (!Number.isFinite(heightM) || heightM < min || heightM > max) {
    throw new ToolError(`height must be between ${min} and ${max} m`);
  }
}

export async function createAvatar(args: {
  userId: string;
  photoUrls: string[];
  heightM: number;
  photoPaths?: string[];
  verified?: boolean;
}): Promise<{ jobId: string; cost: number }> {
  const { userId, photoUrls, heightM } = args;
  const cfg = avatarConfig();
  if (photoUrls.length < cfg.photos.min || photoUrls.length > cfg.photos.max) {
    throw new ToolError(`add ${cfg.photos.min} to ${cfg.photos.max} photos`);
  }
  checkHeight(heightM);

  const { cost } = await avatarPrice(userId);
  if (cost > 0 && (await walletTotal(userId)) < cost) throw new ToolError(`not enough cubes. this costs ${cost}`, 402);

  const profile = must(
    await admin().from('ssx_profiles').select('active_avatar_id').eq('user_id', userId).maybeSingle(),
    'profile',
  ) as { active_avatar_id: string | null } | null;

  const jobId = await insertJob(
    userId,
    KIND,
    'generating',
    {
      height_m: heightM,
      cost,
      photo_paths: args.photoPaths ?? [],
      previous_avatar_id: profile?.active_avatar_id ?? null,
      verified: !!args.verified,
      parent_id: null,
    },
    'already making one. hang on.',
  );

  try {
    const g = cfg.generate;
    const prediction = await startPrediction(g, { prompt: g.prompt, image_input: [...(await guideUrls()), ...photoUrls] });
    await updateJob(jobId, { state: { generate_id: prediction.id } });
  } catch (err) {
    await failJob(jobId, err, KIND);
    throw err;
  }
  return { jobId, cost };
}

// Edit avatar (03d2): the player's current avatar is the template and only the clothes change,
// from outfit photos, a few words, or both. Same generate, cutout and normalize steps after.
// Always costs costs.avatar_change; the old avatar stays in the belt.
export async function createOutfit(args: {
  userId: string;
  baseAvatarId: string;
  photoUrls: string[];
  photoPaths?: string[];
  text?: string;
}): Promise<{ jobId: string; cost: number }> {
  const { userId, baseAvatarId, photoUrls } = args;
  const cfg = avatarConfig();
  const text = (args.text ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, cfg.outfit.text_max);
  if (!photoUrls.length && !text) throw new ToolError('add a photo of the outfit or describe it');
  if (photoUrls.length > cfg.photos.max) throw new ToolError(`up to ${cfg.photos.max} photos`);

  const pick = (cols: string) => admin().from('ssx_avatars').select(cols).eq('id', baseAvatarId).eq('user_id', userId).maybeSingle();
  let found = await pick('id, image_path, raw_path, height_m, verified');
  if (missingColumn(found.error)) found = await pick('id, image_path, raw_path, height_m');
  const base = must(found, 'avatar') as unknown as { id: string; image_path: string; raw_path: string | null; height_m: number | null; verified?: boolean } | null;
  if (!base) throw new ToolError('no such avatar', 404);

  const cost = loadRules().costs.avatar_change;
  if ((await walletTotal(userId)) < cost) throw new ToolError(`not enough cubes. this costs ${cost}`, 402);

  const jobId = await insertJob(
    userId,
    KIND,
    'generating',
    {
      height_m: Number(base.height_m ?? 1.8),
      cost,
      photo_paths: args.photoPaths ?? [],
      previous_avatar_id: base.id,
      // same person: an outfit change of a verified avatar stays verified
      verified: !!base.verified,
      parent_id: base.id,
    },
    'already making one. hang on.',
  );

  try {
    const g = cfg.generate;
    // the raw generation has the plain gray background the model expects; the cutout PNG is the fallback
    const template = await signedUrl(base.raw_path ?? base.image_path);
    const prompt = cfg.outfit.prompt + (text ? ` The new outfit: ${text}.` : ' The new outfit is the one in the other photos.');
    const prediction = await startPrediction(g, { prompt, image_input: [template, ...photoUrls] });
    await updateJob(jobId, { state: { generate_id: prediction.id } });
  } catch (err) {
    await failJob(jobId, err, KIND);
    throw err;
  }
  return { jobId, cost };
}

async function view(job: AvatarJob): Promise<JobView> {
  const v: JobView = { id: job.id, status: job.status, step: job.step };
  if (job.status === 'failed') v.error = 'that did not work. no cubes spent. try again.';
  if (job.status === 'done' && job.output?.avatar_id) {
    const row = must(
      await admin().from('ssx_avatars').select('id, image_path, height_m').eq('id', job.output.avatar_id).single(),
      'avatar',
    ) as { id: string; image_path: string; height_m: number };
    v.avatar = { id: row.id, url: await signedUrl(row.image_path), height_m: Number(row.height_m) };
  }
  return v;
}

// Moves a working job forward by at most one step and reports where it stands.
export async function advanceAvatarJob(userId: string, jobId: string): Promise<JobView> {
  let job = await loadJob<AvatarJob>(userId, jobId, KIND);
  if (job.status !== 'working') return view(job);

  try {
    const { minutes, idleSeconds } = jobAge(job);
    if (minutes > MAX_JOB_MINUTES) throw new Error('job timed out');
    // a step claimed by a call that then died
    const claimed = (job.step === 'cutting' && !job.state.cutout_id) || job.step === 'normalizing';
    if (claimed && idleSeconds > avatarConfig().stale_seconds) throw new Error(`stuck in ${job.step}`);

    if (job.step === 'generating' && job.state.generate_id) await afterGenerate(job);
    else if (job.step === 'cutting' && job.state.cutout_id) await afterCutout(job);
  } catch (err) {
    await failJob(job.id, err, KIND);
  }
  job = await loadJob<AvatarJob>(userId, jobId, KIND);
  return view(job);
}

async function afterGenerate(job: AvatarJob) {
  const url = await finishedPrediction(job.state.generate_id!);
  if (!url || !(await updateJob(job.id, { step: 'cutting' }, 'generating'))) return;

  // keep the paid generation so we can re-normalize later without paying again
  const raw = await download(url);
  const rawPath = `${job.user_id}/avatars/${job.id}-raw.${raw.type.includes('jpeg') ? 'jpg' : 'png'}`;
  await upload(rawPath, raw.bytes, raw.type);

  const c = avatarConfig().cutout;
  const prediction = await startPrediction(c, { [c.image_field]: url });
  await updateJob(job.id, { state: { ...job.state, raw_path: rawPath, cutout_id: prediction.id } });
}

async function afterCutout(job: AvatarJob) {
  const url = await finishedPrediction(job.state.cutout_id!);
  if (!url || !(await updateJob(job.id, { step: 'normalizing' }, 'cutting'))) return;

  const db = admin();
  const userId = job.user_id;
  const cut = await download(url);
  const cutoutPath = `${userId}/avatars/${job.id}-cutout.png`;
  await upload(cutoutPath, cut.bytes, cut.type);

  const { png } = await normalizeAvatar(cut.bytes, job.input.height_m);
  if (job.input.back_of) return finishBackView(job, png);
  const avatarId = randomUUID();
  const imagePath = `${userId}/avatars/${avatarId}.png`;
  await upload(imagePath, png, 'image/png');

  const { count } = await db.from('ssx_avatars').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  await withoutNewColumns(
    (row) => db.from('ssx_avatars').insert(row),
    {
      id: avatarId,
      user_id: userId,
      version: (count ?? 0) + 1,
      image_path: imagePath,
      approved: false,
      height_m: job.input.height_m,
      raw_path: job.state.raw_path ?? null,
      cutout_path: cutoutPath,
      job_id: job.id,
      verified: !!job.input.verified,
      parent_id: job.input.parent_id ?? null,
    },
    NEW_AVATAR_COLUMNS,
    'insert avatar',
  );
  await setActive(userId, { avatarId });

  // charged only once the avatar exists, so a failed job never costs anything
  await charge(userId, job.input.cost, 'avatar', loadRules().rules_version);
  await updateJob(job.id, { status: 'done', step: 'done', output: { avatar_id: avatarId } });
}

// 03d3: the back view goes beside its skin as a one-frame animation; the skin stays active.
async function finishBackView(job: AvatarJob, png: Buffer) {
  const userId = job.user_id;
  const path = `${userId}/animations/${job.id}-back.png`;
  await upload(path, png, 'image/png');
  const now = new Date().toISOString();
  const row = must(
    await admin()
      .from('ssx_animations')
      .insert({ user_id: userId, avatar_id: job.input.back_of, kind: 'custom', name: BACK_NAME, sheet_path: path, cols: 1, rows: 1, fps: 1, status: 'ready', price: job.input.cost, ready_at: now, announced_at: now })
      .select('id')
      .single(),
    'insert back view',
  ) as { id: string };
  await charge(userId, job.input.cost, 'skin_level_1', loadRules().rules_version);
  await updateJob(job.id, { status: 'done', step: 'done', output: { animation_id: row.id } });
}

// Runs the normalizer again on an avatar's saved cutout: no new generation, no cubes.
// Used when the normalize rules change (brief 02d took the baked shadow out).
export async function renormalizeAvatar(userId: string, avatarId: string): Promise<{ url: string }> {
  const db = admin();
  const row = must(
    await db.from('ssx_avatars').select('cutout_path, height_m').eq('id', avatarId).eq('user_id', userId).maybeSingle(),
    'avatar',
  ) as { cutout_path: string | null; height_m: number | null } | null;
  if (!row) throw new ToolError('no such avatar', 404);
  if (!row.cutout_path || !row.height_m) throw new ToolError('this avatar has no saved cutout');

  const { png } = await normalizeAvatar(await readFile(row.cutout_path), Number(row.height_m));
  // a new file name, so no cache anywhere keeps showing the old picture
  const imagePath = `${userId}/avatars/${avatarId}-${Date.now().toString(36)}.png`;
  await upload(imagePath, png, 'image/png');
  must(await db.from('ssx_avatars').update({ image_path: imagePath }).eq('id', avatarId).eq('user_id', userId), 'save avatar');
  return { url: await signedUrl(imagePath) };
}

export async function keepAvatar(userId: string, avatarId: string) {
  must(await admin().from('ssx_avatars').update({ approved: true }).eq('id', avatarId).eq('user_id', userId), 'keep avatar');
}

// "try again": the room goes back to what stood there before this avatar.
export async function discardAvatar(userId: string, avatarId: string) {
  const db = admin();
  const row = must(
    await db.from('ssx_avatars').select('job_id').eq('id', avatarId).eq('user_id', userId).maybeSingle(),
    'avatar',
  ) as { job_id: string | null } | null;
  if (!row) throw new ToolError('no such avatar', 404);
  let previous: string | null = null;
  if (row.job_id) {
    const job = must(await db.from('ssx_jobs').select('input').eq('id', row.job_id).maybeSingle(), 'job') as Pick<AvatarJob, 'input'> | null;
    previous = job?.input.previous_avatar_id ?? null;
  }
  must(
    await db.from('ssx_profiles').update({ active_avatar_id: previous }).eq('user_id', userId).eq('active_avatar_id', avatarId),
    'restore avatar',
  );
}
