// Objects (brief 03f): the numbers both sides agree on. Pure functions, no I/O.

import { tileKey, type Tile } from './walk.js';

export type Size3 = [number, number, number]; // [width, depth, height] meters
export type Rotation = 0 | 90 | 180 | 270;
export const ROTATIONS: Rotation[] = [0, 90, 180, 270];

export const nextRotation = (r: number): Rotation => ROTATIONS[(ROTATIONS.indexOf(r as Rotation) + 1) % 4] ?? 0;

// Width and depth on the floor once turned: a quarter turn swaps them.
export function turnedSize([w, d, h]: Size3, rotation: number): Size3 {
  return rotation === 90 || rotation === 270 ? [d, w, h] : [w, d, h];
}

// How many tiles an object covers: at least one, whole tiles, a little slack so a 1.02 m table
// still fits one tile.
export function footprint(size: Size3, rotation: number): [number, number] {
  const [w, d] = turnedSize(size, rotation);
  const tiles = (m: number) => Math.max(1, Math.ceil(m - 0.05));
  return [tiles(w), tiles(d)];
}

// Every tile under an object whose corner tile is `tile` (it spreads toward +i, +j).
export function footprintTiles(tile: Tile, size: Size3, rotation: number): Tile[] {
  const [tw, td] = footprint(size, rotation);
  const out: Tile[] = [];
  for (let i = 0; i < tw; i++) for (let j = 0; j < td; j++) out.push([tile[0] + i, tile[1] + j]);
  return out;
}

// The middle of the footprint, in grid units (tile (i, j) spans [i, i + 1]).
export function footprintCenter(tile: Tile, size: Size3, rotation: number): [number, number] {
  const [tw, td] = footprint(size, rotation);
  return [tile[0] + tw / 2, tile[1] + td / 2];
}

// The footprint fits: inside the room, on no other object, and no wall runs through it.
export function fits(tiles: Tile[], width: number, depth: number, taken: Set<string>, walls: [number, number, 'x' | 'z'][]): boolean {
  const keys = new Set(tiles.map(tileKey));
  for (const [i, j] of tiles) {
    if (i < 0 || j < 0 || i >= width || j >= depth || taken.has(tileKey([i, j]))) return false;
  }
  for (const [i, j, a] of walls) {
    // a wall edge with tiles of this footprint on both sides cuts through it
    const sides: [Tile, Tile] = a === 'x' ? [[i, j - 1], [i, j]] : [[i - 1, j], [i, j]];
    if (keys.has(tileKey(sides[0])) && keys.has(tileKey(sides[1]))) return false;
  }
  return true;
}

export function clampSize(size: unknown, min: number, max: number): Size3 {
  const arr = Array.isArray(size) ? size : [];
  const v = (i: number, fallback: number) => {
    const n = Number(arr[i]);
    return Math.min(max, Math.max(min, Number.isFinite(n) && n > 0 ? n : fallback));
  };
  return [v(0, 0.5), v(1, 0.5), v(2, 0.5)];
}

// Names for reuse: lowercase words, no punctuation, no leading article or "my", a plural on the
// last word folded ("suitcases" -> "suitcase").
const DROP = new Set(['a', 'an', 'the', 'my', 'some', 'new']);
export function nameKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && DROP.has(words[0])) words.shift();
  const last = words.length - 1;
  if (last >= 0 && words[last].length > 3 && !/\d/.test(words[last])) {
    if (/(ches|shes|sses|xes)$/.test(words[last])) words[last] = words[last].slice(0, -2);
    else if (/[^s]s$/.test(words[last])) words[last] = words[last].slice(0, -1);
  }
  return words.join(' ');
}

// Token overlap of two normalized names, 0 to 1.
export function nameSimilarity(a: string, b: string): number {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const ta = new Set(ka.split(' '));
  const tb = new Set(kb.split(' '));
  let both = 0;
  for (const t of ta) if (tb.has(t)) both++;
  return both / (ta.size + tb.size - both);
}

// The best shared library match at or above `threshold`, or null.
export function bestMatch<T extends { name: string }>(name: string, library: T[], threshold: number): T | null {
  let best: T | null = null;
  let score = 0;
  for (const o of library) {
    const s = nameSimilarity(name, o.name);
    if (s > score) [best, score] = [o, s];
  }
  return score >= threshold ? best : null;
}

// The card: a camera-facing picture of the cutout. Its screen height is the object's height plus
// the top seen from above (tilt), and its width follows the picture. Returns the card's world size
// as a vertical plane (screen height = plane height * cos(tilt)).
export function cardSize(size: Size3, rotation: number, aspect: number, tiltRad: number): { width: number; height: number } {
  const [w, d, h] = turnedSize(size, rotation);
  const screenH = h * Math.cos(tiltRad) + ((w + d) / Math.SQRT2) * Math.sin(tiltRad);
  return { width: screenH * aspect, height: screenH / Math.cos(tiltRad) };
}

// --- starter objects (03y3) ---------------------------------------------------------------------
// Free shared objects listed in config/objects.json (starters.list). Their library rows have the
// id `starter_<key>`. A look other than `card` is drawn by the scene, not from a picture.

export type Look = 'card' | 'box' | 'hue';
export type ObjectFunction = 'open:missions' | 'open:memory' | 'open:history' | 'responder';
export type Surface = 'stable' | 'top';

export interface Starter {
  key: string;
  name: string;
  look: Look;
  size_m: number[];
  surface: Surface;
  top_m?: number;
  function?: ObjectFunction;
  picture: string; // a repo file under public/, used until a generated one is stored
  aspect: number;
  color?: string;
  make?: string; // what to draw for [ make picture ] on the admin desk
  default?: { tile: [number, number] | null }; // given once to every player
}

export const STARTER_PREFIX = 'starter_';
export const starterId = (key: string) => STARTER_PREFIX + key;
export const starterKey = (id: string) => (id.startsWith(STARTER_PREFIX) ? id.slice(STARTER_PREFIX.length) : null);

// The window a function object opens.
export const FUNCTION_WINDOWS: Partial<Record<ObjectFunction, 'missions' | 'memory' | 'history'>> = {
  'open:missions': 'missions',
  'open:memory': 'memory',
  'open:history': 'history',
};

// The stack label (03y3 3c): stable objects keep the height of their top; top objects have none.
export function stackLabel(surface: unknown, heightM: number, topM?: unknown): { surface: Surface; top_m: number | null } {
  if (surface !== 'stable') return { surface: 'top', top_m: null };
  const t = Number(topM);
  return { surface: 'stable', top_m: Number.isFinite(t) && t > 0 ? Math.min(t, heightM) : heightM };
}
