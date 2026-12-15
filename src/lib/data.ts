import type { User } from '@supabase/supabase-js';
import avatarConfig from '../../config/avatar.json';
import surfaceConfig from '../../config/surfaces.json';
import { lifetimeEarned } from '../../shared/level';
import { parseRoom, type Room, type SurfaceTarget, type WallOp } from '../../shared/room';
import { ROOM_RULES } from '../scene/camera';
import cubeRules from '../../config/cubes.json';
import { localDay, type ReceiptLine } from '../../shared/receipt';
import animationConfig from '../../config/animation.json';
import { halfPath, readFit, type Fit } from '../../shared/sheet';
import type { Look, ObjectFunction, Size3, Surface } from '../../shared/objects';
import type { Tile } from '../../shared/walk';
import { blockName, changesFrom } from './changes';
import { timed } from './perf';
import { supabase } from './supabase';

export { blockName, changesFrom };

export interface MissionNote {
  text: string;
  at: string;
}

export interface Mission {
  id: string;
  title: string;
  kind: 'main' | 'sub' | 'today' | 'daily';
  status: 'open' | 'done' | 'dropped';
  parent_id: string | null;
  tier: string | null;
  universal: boolean;
  sort: number;
  notes: MissionNote[];
  next_steps: string[];
  source_dump_id: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface MemoryEntry {
  id: string;
  block: string;
  title: string;
  body: string;
  edited_by_player: boolean;
  created_at: string;
}

// What a mission pays when checked, from config/cubes.json (the server pays the same numbers).
export function missionReward(m: Pick<Mission, 'kind' | 'tier'>): number {
  if (m.kind === 'daily') return cubeRules.daily_warmup.cubes;
  const pay = m.tier ? (cubeRules.mission_tiers as unknown as Record<string, unknown>)[m.tier] : undefined;
  return typeof pay === 'number' ? pay : cubeRules.mission_completed;
}

export interface Wish {
  id: string;
  request: string;
  source_dump_id: string | null;
}

export interface HistoryEntry {
  id: string;
  text: string;
  created_at: string;
  inputType: string;
  spam: boolean;
  risk: boolean;
  cubes: number; // net: earned minus spent
  ledger: { reason: string; delta: number }[];
  response: string | null;
  changes: string[]; // what the input changed, from ssx_dumps.route.results (03b)
  failed: boolean; // 03y3: saved but not read: [ try again ]
  route: Trace | null; // 03y3: what the agents did, for the admin dev trace
}

// The dev trace (03y3): stored in ssx_dumps.route by /api/dump.
export interface Trace {
  plan?: { agent: string; reason: string }[];
  ran?: string[];
  place?: string | null;
  event?: { what: string; date: string | null; when_text: string } | null;
  results?: Record<string, unknown>;
  failed?: string[];
  fallback?: boolean;
  retries?: number;
  trace?: { ms: number; calls: { agent: string; model: string; ms: number; ok: boolean; attempt: number; input_tokens?: number; output_tokens?: number; error?: string }[] };
}

export interface ActiveAvatar {
  id: string;
  url: string;
  heightM: number;
  approved: boolean;
}

// One of the player's own avatars, for the belt in My Avatar (03d2).
export interface OwnAvatar extends ActiveAvatar {
  verified: boolean; // made from photos taken in the moment
  created_at: string;
  level: number; // 03d3: how many animations this skin has (the back view, idle, walk...)
}

// Upgrade skin (03d3, config/avatar.json > upgrade). The default skin loads from repo files and
// counts as the top level.
export const UPGRADE = avatarConfig.upgrade;
export const DEFAULT_SKIN = avatarConfig.default_skin as { file: string; back: string | null; sheets: Record<string, Omit<SheetView, 'pad'>> };
export const presetLevel = (file: string) => (file === DEFAULT_SKIN.file ? UPGRADE.top_level : 0);
export const BACK_NAME = 'back';

// The avatars anyone can stand in (config/avatar.json), as urls under /avatars/.
export const AVATAR_PRESETS: string[] = avatarConfig.presets.files;
export const presetUrl = (file: string) => `/avatars/${file}`;

export interface Game {
  handle: string;
  dumpCount: number;
  wallet: number;
  lifetime: number;
  missions: Mission[]; // every kind and status; the Mission Center sorts them out
  checkedToday: string[]; // dailies checked on the player's local day
  memory: MemoryEntry[];
  wishlist: Wish[];
  history: HistoryEntry[];
  avatar: ActiveAvatar | null; // null = a preset (see `preset`) or the placeholder
  avatarJob: string | null; // id of an avatar job still working
  avatarCount: number; // avatars made so far; the first one is free
  avatars: OwnAvatar[]; // every avatar the player made, newest first (03d2 belt)
  preset: string | null; // a preset file standing in the room instead of an own avatar (03d2)
  profileAnswered: string[]; // profile question ids already paid (03d2)
  profileAnswers: Record<string, string>; // question id -> its memory entry id
  room: Room; // walls and surfaces (the default backdrops until the player edits)
  surfaceJob: string | null; // id of a texture job still working
  location: string; // corner text, '' when unknown (ssx_profiles.location arrives with 03b)
  sheets: { idle?: SheetView; walk?: SheetView }; // the active avatar's live sprite sheets (03d)
  back: string | null; // 03d3: the active skin's back view (level 1): the avatar faces 4 ways
  walkRequest: WalkRequest | null; // the newest walk request for the active avatar that is not live yet
}

export interface SheetView {
  url: string;
  cols: number;
  rows: number;
  fps: number;
  fit: Fit;
  pad: number; // clear px around each frame in the file at `url` (the half-size WebP has some, 03p)
}

export interface WalkRequest {
  id: string;
  status: 'requested' | 'refunded';
  due_at: string | null;
  price: number;
}

export interface ApiResult {
  receipt: ReceiptLine[];
  cubes_awarded: number;
  wallet: number;
  level?: number;
  leveled_up?: boolean;
  dump_id?: string;
  boxes?: number; // 03f: reward boxes that dropped
  offer?: ObjectOffer; // 03f: a photo of something the player owns can join their space
  response?: string; // 03y3: the short line shown in the input box
}

export interface ObjectOffer {
  kind: 'object';
  dump_id: string;
  cost: number;
}

const tzOffsetMin = () => -new Date().getTimezoneOffset();

// All positive ledger rows, paged because the API returns at most 1000 rows per request.
async function lifetimeTotal(uid: string): Promise<number> {
  let total = 0;
  for (let from = 0; ; from += 1000) {
    const rows =
      ok(
        await supabase
          .from('ssx_ledger')
          .select('delta, reason')
          .eq('user_id', uid)
          .gt('delta', 0)
          .order('id')
          .range(from, from + 999),
      ) ?? [];
    total += lifetimeEarned(rows);
    if (rows.length < 1000) return total;
  }
}

function ok<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

async function ensureProfile(user: User): Promise<string> {
  const row = ok(await supabase.from('ssx_profiles').select('display_name').eq('user_id', user.id).maybeSingle());
  if (row?.display_name) return row.display_name;
  const handle = (user.email ?? 'player').split('@')[0].toLowerCase();
  ok(await supabase.from('ssx_profiles').upsert({ user_id: user.id, display_name: handle }));
  return handle;
}

// Signed urls last an hour; reuse one for 50 minutes so no image is fetched twice in a session
// (the url is the browser's and the texture cache's key). Two loads asking at once share one
// request (03p).
const signed = new Map<string, { url: Promise<string>; until: number }>();
function signedFileUrl(path: string): Promise<string> {
  const hit = signed.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const url = (async () => {
    const data = ok(await supabase.storage.from('ssx').createSignedUrl(path, 3600));
    if (!data) throw new Error('no avatar url');
    return data.signedUrl;
  })();
  signed.set(path, { url, until: Date.now() + 50 * 60 * 1000 });
  url.catch(() => signed.delete(path));
  return url;
}

type AvatarState = Pick<Game, 'avatar' | 'avatarJob' | 'avatarCount' | 'avatars' | 'preset' | 'profileAnswered' | 'profileAnswers'>;

interface AvatarRow {
  id: string;
  image_path: string;
  height_m: number | null;
  approved: boolean;
  verified?: boolean;
  created_at: string;
}

// A select that asks for the 03d2 columns first and falls back to the older ones before that
// migration is applied.
async function withFallback<T>(newer: () => PromiseLike<{ data: T; error: { message: string } | null }>, older: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const first = await newer();
  return first.error ? ok(await older()) : first.data;
}

// The avatar is extra: if anything here fails (say the 02c migration is not applied yet),
// the room shows the placeholder and the rest of the game still loads.
async function loadAvatar(uid: string): Promise<AvatarState> {
  const none: AvatarState = { avatar: null, avatarJob: null, avatarCount: 0, avatars: [], preset: null, profileAnswered: [], profileAnswers: {} };
  try {
    const [profile, job, rows, paid, anims] = await Promise.all([
      withFallback(
        () => supabase.from('ssx_profiles').select('active_avatar_id, active_preset, onboarding').eq('user_id', uid).maybeSingle(),
        () => supabase.from('ssx_profiles').select('active_avatar_id, onboarding').eq('user_id', uid).maybeSingle(),
      ),
      supabase.from('ssx_jobs').select('id').eq('user_id', uid).eq('kind', 'avatar').eq('status', 'working').limit(1),
      withFallback(
        () => supabase.from('ssx_avatars').select('id, image_path, height_m, approved, verified, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(40),
        () => supabase.from('ssx_avatars').select('id, image_path, height_m, approved, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(40),
      ),
      supabase.from('ssx_ledger').select('reason').eq('user_id', uid).like('reason', 'profile_q:%'),
      // 03d3: each skin's level is its number of live animations
      supabase.from('ssx_animations').select('avatar_id').eq('user_id', uid).eq('status', 'ready').limit(500),
    ]);
    const levels = new Map<string, number>();
    for (const r of (anims.data ?? []) as { avatar_id: string | null }[]) if (r.avatar_id) levels.set(r.avatar_id, (levels.get(r.avatar_id) ?? 0) + 1);
    const p = (profile ?? {}) as { active_avatar_id?: string | null; active_preset?: string | null; onboarding?: { profile_answers?: Record<string, string> } | null };
    const avatars: OwnAvatar[] = await Promise.all(
      ((rows ?? []) as AvatarRow[]).map(async (r) => ({
        id: r.id,
        url: await signedFileUrl(r.image_path),
        heightM: Number(r.height_m ?? 1.8),
        approved: r.approved,
        verified: !!r.verified,
        created_at: r.created_at,
        level: levels.get(r.id) ?? 0,
      })),
    );
    const preset = p.active_preset && AVATAR_PRESETS.includes(p.active_preset) ? p.active_preset : null;
    const own = avatars.find((a) => a.id === p.active_avatar_id) ?? null;
    return {
      avatar: preset || !own ? null : { id: own.id, url: own.url, heightM: own.heightM, approved: own.approved },
      avatarJob: (ok(job) ?? [])[0]?.id ?? null,
      avatarCount: avatars.length,
      avatars,
      preset,
      profileAnswered: ((paid.data ?? []) as { reason: string }[]).map((r) => r.reason.slice('profile_q:'.length)),
      profileAnswers: p.onboarding?.profile_answers ?? {},
    };
  } catch {
    return none;
  }
}

// Sprite sheets are extra too: without the 03d table the avatar is the still PNG and moves by glitch.
// The default skin (03d3): its sheets and back view are repo files under /avatars/.
function repoSkin(): Pick<Game, 'sheets' | 'walkRequest' | 'back'> {
  const sheets: Game['sheets'] = {};
  for (const kind of ['idle', 'walk'] as const) {
    const sh = DEFAULT_SKIN.sheets[kind];
    const fit = sh && readFit(sh.fit);
    if (sh && fit) sheets[kind] = { ...sh, url: presetUrl(sh.url), fit, pad: 0 };
  }
  return { sheets, walkRequest: null, back: DEFAULT_SKIN.back ? presetUrl(DEFAULT_SKIN.back) : null };
}

async function loadSheets(uid: string, avatarId: string | null, preset: string | null = null): Promise<Pick<Game, 'sheets' | 'walkRequest' | 'back'>> {
  const none = { sheets: {}, walkRequest: null, back: null };
  if (preset === DEFAULT_SKIN.file || (!avatarId && !preset)) return repoSkin();
  if (!avatarId) return none;
  try {
    const rows = (ok(
      await supabase
        .from('ssx_animations')
        .select('id, kind, name, status, sheet_path, cols, rows, fps, fit, due_at, price, created_at')
        .eq('user_id', uid)
        .eq('avatar_id', avatarId)
        .order('created_at', { ascending: false })
        .limit(50),
    ) ?? []) as {
      id: string;
      kind: string;
      name: string | null;
      status: 'requested' | 'ready' | 'refunded';
      sheet_path: string | null;
      cols: number | null;
      rows: number | null;
      fps: number | null;
      fit: unknown;
      due_at: string | null;
      price: number;
    }[];
    const sheets: Game['sheets'] = {};
    for (const kind of ['idle', 'walk'] as const) {
      // the newest live sheet of each kind
      const r = rows.find((x) => x.kind === kind && x.status === 'ready' && x.sheet_path && x.cols && x.rows);
      const fit = r && readFit(r.fit);
      if (!r || !fit) continue;
      // the half-size WebP (03p); a sheet published before it had one plays from the original
      const light = await signedFileUrl(halfPath(r.sheet_path!)).catch(() => null);
      const url = light ?? (await signedFileUrl(r.sheet_path!));
      sheets[kind] = { url, cols: r.cols!, rows: r.rows!, fps: Number(r.fps) || 8, fit, pad: light ? animationConfig.half_sheet.pad_px : 0 };
    }
    const open = sheets.walk ? undefined : rows.find((x) => x.kind === 'walk' && x.status !== 'ready');
    const backRow = rows.find((x) => x.kind === 'custom' && x.name === BACK_NAME && x.status === 'ready' && x.sheet_path);
    return {
      sheets,
      walkRequest: open ? { id: open.id, status: open.status as WalkRequest['status'], due_at: open.due_at, price: open.price } : null,
      back: backRow ? await signedFileUrl(backRow.sheet_path!).catch(() => null) : null,
    };
  } catch {
    return none;
  }
}

export const PRESETS = surfaceConfig.presets;
const PRESET_IDS = PRESETS.map((p) => p.id).filter((id) => id !== 'plain');

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ssx_profiles.location comes with 03b and its shape is not fixed yet: accept a plain string or
// an object with coords and a city. Anything else, or nothing, is an empty line.
export function locationLine(value: unknown): string {
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (!value || typeof value !== 'object') return '';
  const v = value as Record<string, unknown>;
  const lat = num(v.lat ?? v.latitude ?? v.x);
  const lng = num(v.lng ?? v.lon ?? v.longitude ?? v.y);
  const coords = lat !== null && lng !== null ? `${lat.toFixed(2)}, ${lng.toFixed(2)}` : '';
  const city = typeof v.city === 'string' ? v.city.trim().toLowerCase() : '';
  return [coords, city].filter(Boolean).join(' ');
}

// The room and location are extra: without their columns the room is the default and location empty.
// select('*') so a column that does not exist yet (location before 03b) is just missing, not an error.
async function loadRoom(uid: string): Promise<Pick<Game, 'room' | 'surfaceJob' | 'location'>> {
  try {
    const [profile, job] = await Promise.all([
      supabase.from('ssx_profiles').select('*').eq('user_id', uid).maybeSingle(),
      supabase.from('ssx_jobs').select('id').eq('user_id', uid).eq('kind', 'surface').eq('status', 'working').limit(1),
    ]);
    const row = ok(profile) as { room?: unknown; location?: unknown } | null;
    return {
      room: parseRoom(row?.room ?? null, ROOM_RULES, uid, PRESET_IDS),
      surfaceJob: (job.data ?? [])[0]?.id ?? null,
      location: locationLine(row?.location),
    };
  } catch {
    return { room: parseRoom(null, ROOM_RULES, uid, PRESET_IDS), surfaceJob: null, location: '' };
  }
}

// Texture ref -> url the scene can load: presets are static files, the player's own are signed.
export async function textureUrls(room: Room): Promise<Record<string, string>> {
  const refs = new Set([room.floor_texture, room.wall_texture, ...room.walls.map((w) => w.texture)].filter((r): r is string => !!r));
  const out: Record<string, string> = {};
  await Promise.all(
    [...refs].map(async (ref) => {
      try {
        out[ref] = ref.startsWith('preset:') ? `/surfaces/${ref.slice(7)}.jpg` : await signedFileUrl(ref);
      } catch {
        // a texture that will not load leaves the plain color
      }
    }),
  );
  return out;
}

// The game comes in parts (brief 03p). Sign in, app start and coming back to the tab load all of
// them (loadGame); every other action reloads only the parts it changed (loadParts).
export type Part = 'wallet' | 'missions' | 'memory' | 'history' | 'room' | 'avatar';
export const ALL_PARTS: Part[] = ['wallet', 'missions', 'memory', 'history', 'room', 'avatar'];

export const loadGame = (user: User): Promise<Game> =>
  timed('loadGame', async () => {
    const [handle, parts] = await Promise.all([ensureProfile(user), loadAll(user.id, ALL_PARTS)]);
    return { handle, ...parts } as Game;
  });

export const loadParts = (user: User, parts: Part[]): Promise<Partial<Game>> => timed(`load ${parts.join(' ')}`, () => loadAll(user.id, parts));

const LOADERS: Record<Part, (uid: string) => Promise<Partial<Game>>> = {
  wallet: loadWallet,
  missions: loadMissions,
  memory: loadMemory,
  history: loadHistory,
  room: loadRoom,
  avatar: async (uid) => {
    const state = await loadAvatar(uid);
    return { ...state, ...(await loadSheets(uid, state.avatar?.id ?? null, state.preset)) };
  },
};

async function loadAll(uid: string, parts: Part[]): Promise<Partial<Game>> {
  const loaded = await Promise.all([...new Set(parts)].map((p) => LOADERS[p](uid)));
  return Object.assign({}, ...loaded);
}

async function loadWallet(uid: string): Promise<Pick<Game, 'wallet' | 'lifetime'>> {
  const [wallet, lifetime] = await Promise.all([supabase.from('ssx_wallet').select('cubes').eq('user_id', uid).maybeSingle(), lifetimeTotal(uid)]);
  return { wallet: ok(wallet)?.cubes ?? 0, lifetime };
}

async function loadMissions(uid: string): Promise<Pick<Game, 'missions' | 'checkedToday'>> {
  const today = localDay(new Date(), tzOffsetMin());
  const [missions, checks] = await Promise.all([
    supabase.from('ssx_missions').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(400),
    supabase.from('ssx_mission_checks').select('mission_id').eq('user_id', uid).eq('day', today),
  ]);
  return {
    missions: ((ok(missions) ?? []) as Mission[]).map((m) => ({
      ...m,
      kind: m.kind ?? 'main',
      notes: Array.isArray(m.notes) ? m.notes : [],
      next_steps: Array.isArray(m.next_steps) ? m.next_steps : [],
    })),
    checkedToday: ((ok(checks) ?? []) as { mission_id: string }[]).map((c) => c.mission_id),
  };
}

async function loadMemory(uid: string): Promise<Pick<Game, 'memory'>> {
  const memory = await supabase.from('ssx_memory').select('id, block, title, body, edited_by_player, created_at').eq('user_id', uid).order('created_at').limit(300);
  return { memory: (ok(memory) ?? []) as MemoryEntry[] };
}

async function loadHistory(uid: string): Promise<Pick<Game, 'history' | 'dumpCount' | 'wishlist'>> {
  const [count, wishlist, dumps] = await Promise.all([
    supabase.from('ssx_dumps').select('id', { count: 'exact', head: true }).eq('user_id', uid),
    supabase.from('ssx_wishlist').select('id, request, source_dump_id').eq('user_id', uid).order('created_at', { ascending: false }).limit(200),
    supabase.from('ssx_dumps').select('id, raw_text, created_at, input_type, response, route').eq('user_id', uid).order('created_at', { ascending: false }).limit(100),
  ]);

  const dumpRows = ok(dumps) ?? [];
  const ids = dumpRows.map((d) => d.id);
  const [parts, ledger] = ids.length
    ? await Promise.all([
        supabase.from('ssx_dump_parts').select('dump_id, part_index, label, content, signals').in('dump_id', ids),
        supabase.from('ssx_ledger').select('dump_id, delta, reason').in('dump_id', ids),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  const wishRows = (ok(wishlist) ?? []) as Wish[];
  const partRows = (ok(parts) ?? []) as { dump_id: string; label: string; signals: { risk?: boolean } | null }[];
  const ledgerRows = (ok(ledger) ?? []) as { dump_id: string; delta: number; reason: string }[];

  const history = (dumpRows as DumpRow[]).map((d): HistoryEntry => {
    const mine = partRows.filter((p) => p.dump_id === d.id);
    const rows = ledgerRows.filter((l) => l.dump_id === d.id);
    return {
      id: d.id,
      text: d.raw_text ?? '',
      created_at: d.created_at,
      inputType: d.input_type ?? 'text',
      spam: mine.length > 0 && mine.every((p) => p.label === 'spam'),
      risk: mine.some((p) => p.signals?.risk),
      cubes: rows.reduce((a, l) => a + l.delta, 0),
      ledger: rows.map(({ reason, delta }) => ({ reason, delta })),
      response: d.response ?? null,
      changes: changesFrom(d.route),
      failed: failedRoute(d.route),
      route: d.route && typeof d.route === 'object' ? (d.route as Trace) : null,
    };
  });

  return { dumpCount: count.count ?? 0, wishlist: wishRows, history };
}

interface DumpRow {
  id: string;
  raw_text: string | null;
  created_at: string;
  input_type?: string;
  response?: string | null;
  route?: unknown;
}

export const SESSION_ENDED = 'signed out. sign in again to keep going.';

// The session is gone for good: drop it on this device so the sign-in screen shows.
async function sessionEnded(): Promise<never> {
  await supabase.auth.signOut({ scope: 'local' });
  throw new Error(SESSION_ENDED);
}

async function post<T = ApiResult>(path: string, body: Record<string, unknown>): Promise<T> {
  const call = async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return sessionEnded();
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  };
  let res = await call();
  if (res.status === 401) {
    const { error } = await supabase.auth.refreshSession();
    if (error) return sessionEnded();
    res = await call();
    if (res.status === 401) return sessionEnded();
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.error ?? 'something broke. try again.');
  return json as T;
}

// A photo may come with the text (03f): it goes up first, into a one-time slot, then its path is
// sent with the input. live = just taken with the camera.
export interface InputPhoto {
  file: File;
  live: boolean;
}

const failedRoute = (route: unknown) => {
  const r = route as Trace | null | undefined;
  return !!r && ((Array.isArray(r.failed) && r.failed.length > 0) || !!r.fallback);
};

// [ try again ] on an input that was saved but not read (03y3)
export const retryDump = (dumpId: string) => post('/api/dump', { action: 'retry', dump_id: dumpId, tz_offset_min: tzOffsetMin() });

// whether this player gets the admin dev trace (03y3); the server answers 404 for everyone else
export const isAdmin = () => post<{ admin: true }>('/api/admin', { action: 'me' }).then(() => true, () => false);

export async function sendDump(text: string, inputType: 'text' | 'voice', photo?: InputPhoto | null) {
  let extra: Record<string, unknown> = {};
  if (photo) {
    const blob = await shrink(photo.file);
    const slot = await post<{ path: string; token: string }>('/api/dump', { action: 'photo' });
    const { error } = await supabase.storage.from('ssx').uploadToSignedUrl(slot.path, slot.token, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error('photo upload failed. try again.');
    extra = { photo_path: slot.path, live_photo: photo.live };
  }
  return post('/api/dump', { text, input_type: inputType, tz_offset_min: tzOffsetMin(), ...extra, ...(await gpsFix()) });
}

// A photo counts as taken now when it came from the camera a moment ago (03d2, 03f).
export const LIVE_MS = 2 * 60 * 1000;
export const isLive = (file: File, camera: boolean) => camera && Date.now() - file.lastModified < LIVE_MS;

// Upgrade skin level 1 (03d3): the back view. Polled like any avatar job (avatarStatus).
export const startUpgrade = (avatarId: string, level: 1) => post<{ job_id: string; cost: number }>('/api/avatar', { action: 'upgrade', avatar_id: avatarId, level });

// Settings (03x): each behind a typed word, checked again by the server.
export const resetAccount = () => post<{ ok: true }>('/api/account', { action: 'reset', confirm: 'reset' });
export const deleteAccount = () => post<{ ok: true }>('/api/account', { action: 'delete', confirm: 'delete' });

export const completeMission = (missionId: string) => post('/api/mission/check', { mission_id: missionId, tz_offset_min: tzOffsetMin() });

// the player's own edits (03c)
export type MissionEdit =
  | { action: 'add'; kind: 'main' | 'daily'; title: string }
  | { action: 'rename'; mission_id: string; title: string }
  | { action: 'move'; mission_id: string; dir: 'up' | 'down' }
  | { action: 'remove'; mission_id: string };
export const editMission = (edit: MissionEdit) => post<{ ok: true }>('/api/mission/edit', edit);

export const addMemory = (block: string, title: string, body: string) =>
  post<{ ok: true; id: string }>('/api/memory', { action: 'add', block, title, body });
export const removeMemory = (id: string) => post<{ ok: true }>('/api/memory', { action: 'remove', id });

// Editing an entry goes straight to the table: the 03b policy lets players update their own rows,
// and the trigger marks the row as theirs so the memory agent leaves it alone.
export async function updateMemory(id: string, title: string, body: string) {
  const { error } = await supabase.from('ssx_memory').update({ title: title.trim().slice(0, 80), body: body.trim().slice(0, 400) }).eq('id', id);
  if (error) throw new Error('could not save. try again.');
}

// location (brief 03b): only when the player turned it on in settings. The browser asks once.
const GPS_KEY = 'ssx-gps';
export const gpsOn = () => {
  try {
    return localStorage.getItem(GPS_KEY) === 'on';
  } catch {
    return false;
  }
};

function position(timeout: number): Promise<{ lat: number; lng: number } | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 10 * 60000, timeout },
    ),
  );
}

// Turning it on asks the browser right away, so the permission prompt comes from the tap.
export async function setGps(on: boolean): Promise<boolean> {
  if (!on) {
    localStorage.removeItem(GPS_KEY);
    return false;
  }
  const fix = await position(15000);
  if (fix) localStorage.setItem(GPS_KEY, 'on');
  return !!fix;
}

// A fresh enough fix to send with an input, or nothing. Never holds up a send for long.
async function gpsFix(): Promise<{ gps?: { lat: number; lng: number } }> {
  if (!gpsOn()) return {};
  const fix = await position(3000);
  return fix ? { gps: fix } : {};
}

// avatar maker

export interface AvatarJobView {
  id: string;
  status: 'working' | 'done' | 'failed';
  step: string;
  error?: string;
  avatar?: { id: string; url: string; height_m: number };
}

const MAX_EDGE = 1536;

// Phone photos are huge: shrink to a jpeg before upload. Orientation follows the photo's exif.
async function shrink(file: File, maxEdge = MAX_EDGE): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const s = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * s);
  canvas.height = Math.round(bitmap.height * s);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not read that photo'))), 'image/jpeg', 0.9),
  );
}

// Photos go straight to storage through one-time upload slots made by /api; returns their paths.
async function uploadPhotos(photos: File[]): Promise<string[]> {
  if (!photos.length) return [];
  // not photos.map(shrink): map would pass the index as maxEdge
  const blobs = await Promise.all(photos.map((photo) => shrink(photo)));
  const prep = await post<{ uploads: { path: string; token: string }[] }>('/api/avatar', { action: 'prepare', count: blobs.length });
  await Promise.all(
    prep.uploads.map(async ({ path, token }, i) => {
      const { error } = await supabase.storage.from('ssx').uploadToSignedUrl(path, token, blobs[i], { contentType: 'image/jpeg' });
      if (error) throw new Error('photo upload failed. try again.');
    }),
  );
  return prep.uploads.map((u) => u.path);
}

// live (03d2): every photo was just taken with the camera, so the avatar is marked verified.
export async function startAvatar(photos: File[], heightM: number, live = false): Promise<{ job_id: string; cost: number }> {
  const paths = await uploadPhotos(photos);
  return post('/api/avatar', { action: 'create', photo_paths: paths, height_m: heightM, live });
}

// Edit avatar (03d2): the same person in a new outfit, from photos of it, a few words, or both.
export async function startOutfit(avatarId: string, photos: File[], text: string): Promise<{ job_id: string; cost: number }> {
  const paths = await uploadPhotos(photos);
  return post('/api/avatar', { action: 'outfit', avatar_id: avatarId, photo_paths: paths, text });
}

// Who stands in the room: one of yours or a preset. Free (03d2).
export const chooseAvatar = (choice: { avatar_id: string } | { preset: string }) => post<{ ok: true }>('/api/avatar', { action: 'use', ...choice });

// A profile completion answer (03d2): saved to memory, pays once per question.
export const answerProfile = (questionId: string, text: string) => post('/api/memory', { action: 'profile', question_id: questionId, text });

export const avatarStatus = (jobId: string) => post<AvatarJobView>('/api/avatar', { action: 'status', job_id: jobId });
export const keepAvatar = (avatarId: string) => post<{ ok: true }>('/api/avatar', { action: 'keep', avatar_id: avatarId });
export const discardAvatar = (avatarId: string) => post<{ ok: true }>('/api/avatar', { action: 'discard', avatar_id: avatarId });

// room edits (brief 02d)

export interface SurfaceJobView {
  id: string;
  status: 'working' | 'done' | 'failed';
  step: string;
  error?: string;
  room?: Room;
}

export const editWalls = (ops: WallOp[]) => post<{ room: Room }>('/api/room', { action: 'walls', ops });

export const setSurfacePreset = (target: SurfaceTarget, preset: string) =>
  post<{ room: Room }>('/api/room', { action: 'surface', target, preset });

export const describeSurface = (target: SurfaceTarget, prompt: string) =>
  post<{ job_id: string; cost: number }>('/api/room', { action: 'surface', target, prompt });

export async function photoSurface(target: SurfaceTarget, photo: File): Promise<{ job_id: string; cost: number }> {
  const blob = await shrink(photo, 1024);
  const slot = await post<{ path: string; token: string }>('/api/room', { action: 'photo' });
  const { error } = await supabase.storage.from('ssx').uploadToSignedUrl(slot.path, slot.token, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('photo upload failed. try again.');
  return post('/api/room', { action: 'surface', target, photo_path: slot.path });
}

export const surfaceStatus = (jobId: string) => post<SurfaceJobView>('/api/room', { action: 'status', job_id: jobId });

// objects (brief 03f)

export type ObjectState = 'boxed' | 'placed' | 'stored';
export type ObjectAction = 'drop' | 'move' | 'rotate' | 'store' | 'place' | 'remove' | 'open';

export interface PlacedObject {
  id: string;
  state: ObjectState;
  tile: Tile | null; // null = not set down yet: the client drops it near the avatar
  rotation: number;
  reality: 'real' | 'imagined';
  verified: boolean;
  mission_id: string | null;
  memory_id: string | null;
  source_dump_id: string | null;
  created_at: string;
  // null = still being made. look: card (the picture) or drawn by the scene (03y3); function: what a tap opens
  object: { id: string; name: string; size: Size3; aspect: number; url: string; source: string; look: Look; function: ObjectFunction | null; surface: Surface; color?: string } | null;
}

export interface ObjectsView {
  objects: PlacedObject[];
  jobs: { id: string; step: string; room_object_id: string | null }[];
}

export interface ObjectJobView {
  id: string;
  status: 'working' | 'done' | 'failed';
  step: string;
  error?: string;
  room_object_id?: string;
}

export const ITEM_PRICE = cubeRules.costs.item;
const NO_OBJECTS: ObjectsView = { objects: [], jobs: [] };

// Objects are extra: before the 03f migration (or offline) the room just has none.
export async function loadObjects(): Promise<ObjectsView> {
  try {
    return await post<ObjectsView>('/api/objects', { action: 'list' });
  } catch {
    return NO_OBJECTS;
  }
}

export const objectAct = (id: string, act: ObjectAction, tile?: Tile | null) =>
  post<{ ok: true; waiting?: boolean }>('/api/objects', { action: 'act', id, do: act, ...(tile ? { tile } : {}) });

// a free starter from the belt in the add-object sheet (03y3)
export const placeStarterObject = (key: string, tile: Tile) => post<{ room_object_id: string }>('/api/objects', { action: 'starter', key, tile });

export const objectStatus = (jobId: string) => post<ObjectJobView>('/api/objects', { action: 'status', job_id: jobId });

// From a floor tile in edit mode: a few words (imagined) or a photo (real; verified when live).
export async function makeObject(input: { prompt?: string; photo?: InputPhoto; tile?: Tile | null }): Promise<{ job_id: string; cost: number }> {
  let photo: Record<string, unknown> = {};
  if (input.photo) {
    const blob = await shrink(input.photo.file);
    const slot = await post<{ path: string; token: string }>('/api/objects', { action: 'prepare' });
    const { error } = await supabase.storage.from('ssx').uploadToSignedUrl(slot.path, slot.token, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error('photo upload failed. try again.');
    photo = { photo_path: slot.path, live: input.photo.live };
  }
  return post('/api/objects', { action: 'make', ...(input.prompt ? { prompt: input.prompt } : {}), ...photo, ...(input.tile ? { tile: input.tile } : {}) });
}

// The photo that came with an input (the receipt's offer).
export const objectFromDump = (dumpId: string) => post<{ job_id: string; cost: number }>('/api/objects', { action: 'from_dump', dump_id: dumpId });

// A possessions entry in Memory: made now, or the one made before comes back out.
export const objectFromMemory = (memoryId: string) =>
  post<{ job_id?: string; cost?: number; room_object_id?: string }>('/api/objects', { action: 'from_memory', memory_id: memoryId });

// walking and animations (brief 03d)

export const requestWalk = () => post<{ animation: { id: string; status: string; due_at: string; price: number }; wallet: number }>('/api/animation', { action: 'request', kind: 'walk' });

// On load: refunds overdue requests and returns overlay lines (`your walk is ready`), if any.
export const animationNews = () => post<ApiResult & { refunded: number }>('/api/animation', { action: 'news' });

// The admin desk. A 404 means this player is not an admin.
export interface AdminRow {
  id: string;
  kind: string;
  name: string | null;
  status: string;
  price: number;
  due_at: string | null;
  created_at: string;
  ready_at: string | null;
  player: string;
  avatar_id: string | null;
  thumb: string | null;
}

export interface AdminList {
  refunded: number;
  email?: 'resend' | 'admin page only'; // 03x: how a new walk request reaches Munzir
  open: AdminRow[];
  recent: AdminRow[];
  avatars: { id: string; player: string; height_m: number; thumb: string | null }[];
}

export interface SheetReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  width: number;
  height: number;
  cols: number;
  rows: number;
  fps: number;
  fit: Fit | null;
  drift: number;
}

export const adminList = () => post<AdminList>('/api/admin', { action: 'list' });

// Uploads a sheet into the avatar owner's folder and returns its path.
export async function uploadSheet(avatarId: string, file: File): Promise<string> {
  const slot = await post<{ path: string; token: string }>('/api/admin', { action: 'upload_url', avatar_id: avatarId });
  const { error } = await supabase.storage.from('ssx').uploadToSignedUrl(slot.path, slot.token, file, { contentType: 'image/png' });
  if (error) throw new Error('upload failed. try again.');
  return slot.path;
}

export interface SheetTarget {
  avatar_id: string;
  kind: 'idle' | 'walk' | 'custom';
  path: string;
  request_id?: string;
  name?: string;
  cols?: number;
  rows?: number;
  fps?: number;
}

export const inspectSheet = (t: SheetTarget) => post<{ report: SheetReport; preview: string | null }>('/api/admin', { action: 'inspect', ...t });
export const publishSheet = (t: SheetTarget) => post<{ animation: { id: string; kind: string; status: string }; report: SheetReport }>('/api/admin', { action: 'publish', ...t });

// starter objects on the admin desk (03y3)
export interface AdminStarter {
  key: string;
  name: string;
  look: Look;
  picture: string | null;
  made: boolean;
}
export const adminStarters = () => post<{ starters: AdminStarter[] }>('/api/admin', { action: 'starters' });
export const makeStarterPicture = (key: string) => post<{ job_id: string }>('/api/admin', { action: 'starter_picture', key });
