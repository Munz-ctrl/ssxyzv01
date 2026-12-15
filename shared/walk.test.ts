import { describe, expect, it } from 'vitest';
import type { Edge } from './room.js';
import { along, besideTile, canStep, clearLine, destination, diagonalOf, facing4, facing8, findPath, makeGrid, pathLength, segDist, smoothPath, stillFor, tileAt, type Point, type Tile } from './walk.js';

// A wall across the room on grid line j = 3, from i = 0 to i = 4: tiles (0..3, 2) and (0..3, 3)
// can't cross; the way round is past its open end at i = 4 and 5.
const fence: Edge[] = [0, 1, 2, 3].map((i) => [i, 3, 'x'] as Edge);
const room = (walls: Edge[] = [], taken: Tile[] = []) => makeGrid(6, 6, walls, taken);

describe('pathfinder (03d)', () => {
  it('walks straight and diagonal on an open floor', () => {
    const g = room();
    expect(findPath(g, [0, 0], [3, 0])).toEqual([[1, 0], [2, 0], [3, 0]]);
    expect(findPath(g, [0, 0], [2, 2])).toEqual([[1, 1], [2, 2]]);
    expect(findPath(g, [1, 1], [1, 1])).toEqual([]);
  });

  it('goes around a wall, never through it', () => {
    const g = room(fence);
    const path = findPath(g, [1, 2], [1, 3])!;
    expect(path.at(-1)).toEqual([1, 3]);
    // every step is legal, and the route passes the open end of the wall
    let at: Tile = [1, 2];
    for (const t of path) {
      expect(canStep(g, at, t)).toBe(true);
      at = t;
    }
    expect(path.some(([i]) => i >= 4)).toBe(true);
  });

  it('does not cut a corner past a wall end', () => {
    const g = room(fence);
    // (3,2) -> (4,3) would slip diagonally round the end of the wall at point (4, 3)
    expect(canStep(g, [3, 2], [4, 3])).toBe(false);
    expect(canStep(g, [4, 2], [5, 3])).toBe(true);
  });

  it('does not squeeze diagonally between two items', () => {
    const g = room([], [
      [1, 0],
      [0, 1],
    ]);
    expect(canStep(g, [0, 0], [1, 1])).toBe(false);
    expect(findPath(g, [0, 0], [1, 1])).toBeNull();
  });

  it('a wall segment blocks only its own side', () => {
    const g = room([[2, 0, 'z']]);
    expect(canStep(g, [1, 0], [2, 0])).toBe(false);
    expect(canStep(g, [1, 1], [2, 1])).toBe(true);
  });

  it('a tap on a blocked or walled-off tile goes to the nearest free tile', () => {
    const g = room([], [[3, 3]]);
    const d = destination(g, [0, 0], [3, 3]);
    expect(Math.hypot(d[0] - 3, d[1] - 3)).toBe(1);
    // outside the room: the nearest edge tile
    expect(destination(room(), [0, 0], [9, 2])).toEqual([5, 2]);
    // a closed pocket: the closest reachable tile on this side
    const box: Edge[] = [
      [4, 4, 'x'],
      [5, 4, 'x'],
      [4, 4, 'z'],
      [4, 5, 'z'],
    ];
    expect(destination(room(box), [0, 0], [5, 4])).toEqual([5, 3]);
  });

  it('stands beside an object, on its own side of a wall', () => {
    const g = room([[3, 2, 'z']], [[3, 2]]);
    // the side at (2, 2) is behind the wall, so it walks to another side
    const t = besideTile(g, [0, 2], [3, 2])!;
    expect(Math.abs(t[0] - 3) + Math.abs(t[1] - 2)).toBe(1);
    expect(t).not.toEqual([2, 2]);
  });
});

describe('facing (03d)', () => {
  it('8 screen octants like the old game', () => {
    expect(facing8(1, 0)).toBe('right');
    expect(facing8(0, 1)).toBe('down');
    expect(facing8(-1, -1)).toBe('up-left');
    expect(facing8(0.9, 0.5)).toBe('down-right');
  });

  it('idle collapses to 4 directions', () => {
    expect(facing4(1, 0.6)).toBe('right');
    expect(facing4(0.2, 1)).toBe('down');
    expect(facing4(-1, -0.2)).toBe('left');
    expect(facing4(0, -1)).toBe('up');
  });
});

describe('walking along a path', () => {
  const pts: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 2],
  ];
  it('measures and samples the polyline', () => {
    expect(pathLength(pts)).toBe(3);
    expect(along(pts, 0.5)).toEqual({ at: [0.5, 0], seg: 0, done: false });
    expect(along(pts, 2)).toEqual({ at: [1, 1], seg: 1, done: false });
    expect(along(pts, 5)).toEqual({ at: [1, 2], seg: 1, done: true });
  });
});

describe('straight lines (03y2)', () => {
  const R = 0.2;
  const centers = (start: Tile, path: Tile[]): Point[] => [start, ...path].map(([i, j]) => [i + 0.5, j + 0.5]);

  it('measures segment distance', () => {
    expect(segDist([0, 0], [2, 2], [0, 2], [2, 0])).toBe(0);
    expect(segDist([0, 0], [1, 0], [0, 1], [1, 1])).toBeCloseTo(1);
  });

  it('walks an open room in one straight leg at any angle', () => {
    const g = makeGrid(6, 6, []);
    const pts = centers([0, 0], findPath(g, [0, 0], [5, 2])!);
    expect(pts.length).toBeGreaterThan(2);
    expect(smoothPath(g, pts, R)).toEqual([[0.5, 0.5], [5.5, 2.5]]);
  });

  it('goes around a wall in a few legs that keep clear of it', () => {
    // a wall along x = 3 from z = 0 to z = 4: between tiles (2, j) and (3, j)
    const walls: Edge[] = [0, 1, 2, 3].map((j) => [3, j, 'z'] as Edge);
    const g = makeGrid(6, 6, walls);
    const path = findPath(g, [1, 0], [5, 0])!;
    const legs = smoothPath(g, centers([1, 0], path), R);
    expect(legs.length).toBeLessThan(path.length + 1);
    expect(legs.length).toBeGreaterThanOrEqual(3);
    for (let k = 0; k < legs.length - 1; k++) expect(clearLine(g, legs[k], legs[k + 1], R)).toBe(true);
    expect(clearLine(g, [1.5, 0.5], [5.5, 0.5], R)).toBe(false);
  });

  it('keeps clear of items', () => {
    const g = makeGrid(6, 6, [], [[2, 2]]);
    expect(clearLine(g, [0.5, 2.5], [5.5, 2.5], R)).toBe(false);
    expect(clearLine(g, [0.5, 1.5], [5.5, 1.5], R)).toBe(true);
    const legs = smoothPath(g, centers([0, 2], findPath(g, [0, 2], [5, 2])!), R);
    for (let k = 0; k < legs.length - 1; k++) expect(clearLine(g, legs[k], legs[k + 1], R)).toBe(true);
  });

  it('finds the tile under a point', () => {
    const g = makeGrid(6, 6, []);
    expect(tileAt(g, [2.3, 4.9])).toEqual([2, 4]);
    expect(tileAt(g, [-0.1, 6.2])).toEqual([0, 5]);
  });
});

describe('4 facings from front and back (03d3)', () => {
  it('keeps the side or the vertical on a straight move', () => {
    expect(diagonalOf('down', 'up-right')).toBe('down-right');
    expect(diagonalOf('left', 'up-right')).toBe('up-left');
    expect(diagonalOf('down-left', 'up-right')).toBe('down-left');
  });
  it('front, mirrored front, back, mirrored back', () => {
    const front = 'down-left' as const;
    expect(stillFor('down-left', front)).toEqual({ back: false, mirror: false });
    expect(stillFor('down-right', front)).toEqual({ back: false, mirror: true });
    expect(stillFor('up-right', front)).toEqual({ back: true, mirror: false });
    expect(stillFor('up-left', front)).toEqual({ back: true, mirror: true });
  });
});
