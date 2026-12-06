import { describe, expect, it } from 'vitest';
import type { Edge } from './room.js';
import { along, besideTile, canStep, destination, facing4, facing8, findPath, makeGrid, pathLength, type Tile } from './walk.js';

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
