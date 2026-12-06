// Tap to move (brief 03d): the room as a tile grid, walls as blocked tile edges, A* in 8
// directions with no corner cutting, and the screen facing of a step.
// Tiles use the same numbers as the room: tile (i, j) has grid points (i, j) and (i + 1, j + 1)
// as corners, so wall [i, j, 'x'] sits between tiles (i, j - 1) and (i, j), and wall [i, j, 'z']
// between tiles (i - 1, j) and (i, j).

import type { Edge } from './room.js';

export type Tile = [number, number];

export interface Grid {
  width: number; // tiles 0 .. width - 1
  depth: number;
  walls: Set<string>; // edgeKey of every wall segment
  taken: Set<string>; // tileKey of every tile an item stands on
}

export const tileKey = ([i, j]: Tile) => `${i},${j}`;
const edgeKey = (i: number, j: number, a: 'x' | 'z') => `${a}:${i}:${j}`;

export function makeGrid(width: number, depth: number, walls: Edge[], taken: Tile[] = []): Grid {
  return { width, depth, walls: new Set(walls.map(([i, j, a]) => edgeKey(i, j, a))), taken: new Set(taken.map(tileKey)) };
}

export const inside = (g: Grid, [i, j]: Tile) => i >= 0 && j >= 0 && i < g.width && j < g.depth;
export const free = (g: Grid, t: Tile) => inside(g, t) && !g.taken.has(tileKey(t));

// A wall between two tiles that share a side.
function wallBetween(g: Grid, [i, j]: Tile, [k, l]: Tile): boolean {
  if (j === l) return g.walls.has(edgeKey(Math.max(i, k), j, 'z'));
  return g.walls.has(edgeKey(i, Math.max(j, l), 'x'));
}

function straight(g: Grid, a: Tile, b: Tile) {
  return free(g, b) && !wallBetween(g, a, b);
}

// One step to a neighbour. A diagonal needs both L-shaped routes open: no squeezing past a wall
// end or between two items.
export function canStep(g: Grid, a: Tile, b: Tile): boolean {
  const di = b[0] - a[0];
  const dj = b[1] - a[1];
  if (Math.abs(di) > 1 || Math.abs(dj) > 1 || (di === 0 && dj === 0)) return false;
  if (di === 0 || dj === 0) return straight(g, a, b);
  const viaI: Tile = [a[0] + di, a[1]];
  const viaJ: Tile = [a[0], a[1] + dj];
  return straight(g, a, viaI) && straight(g, viaI, b) && straight(g, a, viaJ) && straight(g, viaJ, b);
}

const STEPS: Tile[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const octile = (a: Tile, b: Tile) => {
  const dx = Math.abs(a[0] - b[0]);
  const dy = Math.abs(a[1] - b[1]);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
};

// A* from start to goal. Returns the tiles after start, ending on goal; [] when already there;
// null when there is no way.
export function findPath(g: Grid, start: Tile, goal: Tile): Tile[] | null {
  if (start[0] === goal[0] && start[1] === goal[1]) return [];
  if (!free(g, goal)) return null;
  const startKey = tileKey(start);
  const goalKey = tileKey(goal);
  const cost = new Map<string, number>([[startKey, 0]]);
  const from = new Map<string, string>();
  const tiles = new Map<string, Tile>([[startKey, start]]);
  const open = new Map<string, number>([[startKey, octile(start, goal)]]);
  while (open.size) {
    let key = '';
    let best = Infinity;
    for (const [k, f] of open) if (f < best) [key, best] = [k, f];
    open.delete(key);
    if (key === goalKey) {
      const path: Tile[] = [];
      for (let k: string | undefined = key; k && k !== startKey; k = from.get(k)) path.push(tiles.get(k)!);
      return path.reverse();
    }
    const at = tiles.get(key)!;
    for (const [di, dj] of STEPS) {
      const next: Tile = [at[0] + di, at[1] + dj];
      if (!canStep(g, at, next)) continue;
      const nk = tileKey(next);
      const c = cost.get(key)! + (di && dj ? Math.SQRT2 : 1);
      if (c >= (cost.get(nk) ?? Infinity)) continue;
      cost.set(nk, c);
      from.set(nk, key);
      tiles.set(nk, next);
      open.set(nk, c + octile(next, goal));
    }
  }
  return null;
}

// Every tile reachable from start, with its walking distance.
export function reachable(g: Grid, start: Tile): Map<string, { tile: Tile; cost: number }> {
  const out = new Map<string, { tile: Tile; cost: number }>([[tileKey(start), { tile: start, cost: 0 }]]);
  const queue: Tile[] = [start];
  while (queue.length) {
    // small grids: a plain scan for the cheapest open tile is fine
    queue.sort((a, b) => out.get(tileKey(a))!.cost - out.get(tileKey(b))!.cost);
    const at = queue.shift()!;
    const base = out.get(tileKey(at))!.cost;
    for (const [di, dj] of STEPS) {
      const next: Tile = [at[0] + di, at[1] + dj];
      if (!canStep(g, at, next)) continue;
      const c = base + (di && dj ? Math.SQRT2 : 1);
      const k = tileKey(next);
      if (c >= (out.get(k)?.cost ?? Infinity)) continue;
      out.set(k, { tile: next, cost: c });
      queue.push(next);
    }
  }
  return out;
}

// Where a tap sends the avatar: the tapped tile when it is free and reachable, else the reachable
// free tile closest to it (fewest steps on a tie). Taps outside the room land on its nearest edge.
export function destination(g: Grid, start: Tile, tapped: Tile): Tile {
  const reach = reachable(g, start);
  if (reach.has(tileKey(tapped))) return tapped;
  let best = start;
  let bestD = Infinity;
  let bestCost = Infinity;
  for (const { tile, cost } of reach.values()) {
    const d = Math.hypot(tile[0] - tapped[0], tile[1] - tapped[1]);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) < 1e-9 && cost < bestCost)) [best, bestD, bestCost] = [tile, d, cost];
  }
  return best;
}

// The tile to stand on to use an object: a reachable side neighbour with no wall in between,
// the nearest by walking; a corner neighbour only when no side is open. null when it can't be reached.
export function besideTile(g: Grid, start: Tile, object: Tile): Tile | null {
  const reach = reachable(g, start);
  const pick = (cands: Tile[]) => {
    let best: Tile | null = null;
    let bestCost = Infinity;
    for (const t of cands) {
      const r = reach.get(tileKey(t));
      if (r && r.cost < bestCost) [best, bestCost] = [t, r.cost];
    }
    return best;
  };
  const sides = STEPS.slice(0, 4)
    .map(([di, dj]) => [object[0] + di, object[1] + dj] as Tile)
    .filter((t) => !wallBetween(g, t, object));
  const corners = STEPS.slice(4).map(([di, dj]) => [object[0] + di, object[1] + dj] as Tile);
  return pick(sides) ?? pick(corners);
}

// Screen facing. dx right, dy down (screen pixels or meters), like facing8FromAngle in the old game.
export type Facing8 = 'right' | 'down-right' | 'down' | 'down-left' | 'left' | 'up-left' | 'up' | 'up-right';
export type Facing4 = 'down' | 'up' | 'left' | 'right';
const OCTANTS: Facing8[] = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'];

export function facing8(dx: number, dy: number): Facing8 {
  const octant = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  return OCTANTS[octant];
}

// Idle sheets have 4 directions: the old game's quadrant split of the last walking vector.
export function facing4(dx: number, dy: number): Facing4 {
  const a = Math.atan2(dy, dx);
  if (a > -Math.PI * 0.75 && a < -Math.PI * 0.25) return 'up';
  if (a > Math.PI * 0.25 && a < Math.PI * 0.75) return 'down';
  if (a > -Math.PI * 0.25 && a < Math.PI * 0.25) return 'right';
  return 'left';
}

// Where along a polyline the walker is after `dist` meters, and which segment it is on.
export function along(points: [number, number][], dist: number): { at: [number, number]; seg: number; done: boolean } {
  let left = Math.max(0, dist);
  for (let s = 0; s < points.length - 1; s++) {
    const [ax, az] = points[s];
    const [bx, bz] = points[s + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (left <= len) {
      const t = len ? left / len : 1;
      return { at: [ax + (bx - ax) * t, az + (bz - az) * t], seg: s, done: false };
    }
    left -= len;
  }
  return { at: points[points.length - 1], seg: Math.max(0, points.length - 2), done: true };
}

export const pathLength = (points: [number, number][]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
