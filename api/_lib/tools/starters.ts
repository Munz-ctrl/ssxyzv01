import { clampSize, nameKey, stackLabel, starterId, type Starter } from '../../../shared/objects.js';
import type { Tile } from '../../../shared/walk.js';
import { admin, must } from '../http.js';
import { ToolError } from '../jobs.js';
import { objectConfig, tilesFree } from './makeObject.js';

// Starter objects (brief 03y3): free shared library rows from config/objects.json. Every player can
// place one at once from the add-object sheet, and some (the mission board, the test box) are
// given to every player once.

export const starterList = (): Starter[] => objectConfig().starters.list;
const starterOf = (key: unknown) => starterList().find((s) => s.key === key) ?? null;

// The library rows, written from config once per server instance. A row keeps a picture made on
// the admin desk (ref_image_path): config never overwrites it.
let synced: Promise<void> | null = null;
export function syncStarters(): Promise<void> {
  synced ??= (async () => {
    const cfg = objectConfig();
    const rows = starterList().map((s) => {
      const size = clampSize(s.size_m, cfg.size_limits_m.min, cfg.size_limits_m.max);
      return {
        id: starterId(s.key),
        name: s.name,
        name_key: nameKey(s.name),
        category: 'starter',
        real_size_m: size,
        footprint_w: size[0],
        footprint_d: size[1],
        height_m: size[2],
        ref_aspect: s.aspect,
        source: 'starter',
        shared: true,
        is_active: true,
        function: s.function ?? null,
        ...stackLabel(s.surface, size[2], s.top_m),
      };
    });
    must(await admin().from('ssx_objects').upsert(rows, { onConflict: 'id' }), 'starter rows');
  })().catch((err) => {
    synced = null; // try again next time
    throw err;
  });
  return synced;
}

interface Onboarding {
  starters_given?: string[];
  [k: string]: unknown;
}

// The defaults every player gets once: the mission board, the test box (it stood in every room
// before 03y3). Recorded in the profile, so one the player removes does not come back.
export async function giveStarters(userId: string): Promise<void> {
  const defaults = starterList().filter((s) => s.default);
  if (!defaults.length) return;
  const db = admin();
  const profile = must(await db.from('ssx_profiles').select('onboarding').eq('user_id', userId).maybeSingle(), 'profile') as { onboarding: Onboarding | null } | null;
  if (!profile) return; // no profile yet: the next list gives them
  const given = new Set(profile.onboarding?.starters_given ?? []);
  const missing = defaults.filter((s) => !given.has(s.key));
  if (!missing.length) return;
  await syncStarters();
  for (const s of missing) {
    // a tile that is no longer free is dropped: the client sets it down near the avatar
    const tile = s.default!.tile;
    const free = tile ? await tilesFree(userId, tile, clampSize(s.size_m, 0.05, 3), 0, null) : false;
    await insertPlacement(userId, s, free ? tile : null);
    given.add(s.key);
  }
  must(
    await db
      .from('ssx_profiles')
      .update({ onboarding: { ...(profile.onboarding ?? {}), starters_given: [...given] } })
      .eq('user_id', userId),
    'starters given',
  );
}

async function insertPlacement(userId: string, s: Starter, tile: Tile | null): Promise<string> {
  const row = must(
    await admin()
      .from('ssx_room_objects')
      .insert({
        user_id: userId,
        object_id: starterId(s.key),
        state: 'placed',
        tile_x: tile?.[0] ?? null,
        tile_y: tile?.[1] ?? null,
        rotation: 0,
        reality: 'imagined',
        verified: false,
        placed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
    'place starter',
  ) as { id: string };
  return row.id;
}

// From the starter belt in the add-object sheet: on that tile, at once, free.
export async function placeStarter(userId: string, key: unknown, tile: Tile | null): Promise<{ room_object_id: string }> {
  const s = starterOf(key);
  if (!s) throw new ToolError('no such object');
  if (!tile) throw new ToolError('pick a tile');
  await syncStarters();
  if (!(await tilesFree(userId, tile, clampSize(s.size_m, 0.05, 3), 0, null))) throw new ToolError('no room there');
  return { room_object_id: await insertPlacement(userId, s, tile) };
}

// The admin desk's [ make picture ]: the object pipeline draws the starter once (Nano Banana, then
// the cutout) into the shared library. Free, nothing placed. The admin page polls the job.
export async function startStarterPicture(userId: string, key: unknown): Promise<{ job_id: string }> {
  const s = starterOf(key);
  if (!s) throw new ToolError('no such object');
  if (s.look !== 'card') throw new ToolError('this one is drawn by the room, not from a picture');
  await syncStarters();
  const inserted = await admin()
    .from('ssx_jobs')
    .insert({ user_id: userId, kind: `object_starter:${s.key}`, step: 'naming', input: { live: false, reality: 'imagined', cost: 0, starter_key: s.key } })
    .select('id')
    .single();
  if (inserted.error) {
    if (inserted.error.code === '23505') throw new ToolError('already making it', 409);
    throw new Error(`insert job: ${inserted.error.message}`);
  }
  return { job_id: (inserted.data as { id: string }).id };
}
