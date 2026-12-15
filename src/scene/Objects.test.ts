import { describe, expect, it } from 'vitest';
import type { PlacedObject } from '../lib/data';
import { dropTile, pictureUv, tilesOf } from './Objects';

const item = (over: Partial<PlacedObject>): PlacedObject => ({
  id: 'a',
  state: 'placed',
  tile: null,
  rotation: 0,
  reality: 'imagined',
  verified: false,
  mission_id: null,
  memory_id: null,
  source_dump_id: null,
  created_at: '2026-12-06T00:00:00Z',
  object: { id: 'o', name: 'sofa', size: [2.1, 0.9, 0.8], aspect: 1.5, url: 'x', source: 'generated', look: 'card', function: null, surface: 'top' },
  ...over,
});

describe('objects in the room (03f)', () => {
  it('covers the footprint once it has a tile, nothing before', () => {
    expect(tilesOf(item({}))).toEqual([]);
    expect(tilesOf(item({ tile: [1, 1] }))).toEqual([[1, 1], [2, 1], [3, 1]]);
    expect(tilesOf(item({ tile: [1, 1], rotation: 90 }))).toEqual([[1, 1], [1, 2], [1, 3]]);
  });

  it('sets an untiled object down next to the avatar, never on it, and where it fits', () => {
    const small = item({ object: { id: 'o', name: 'lamp', size: [0.4, 0.4, 1.5], aspect: 0.3, url: 'x', source: 'generated', look: 'card', function: null, surface: 'top' } });
    const t = dropTile(small, [3, 3], 6, 6, new Set(), [])!;
    expect(t).not.toEqual([3, 3]);
    expect(Math.max(Math.abs(t[0] - 3), Math.abs(t[1] - 3))).toBe(1);
    // a three-tile sofa does not run off the room or through the taken tiles
    const sofa = dropTile(item({}), [5, 5], 6, 6, new Set(['3,5', '4,4']), [])!;
    expect(sofa[0] + 2).toBeLessThan(6);
    // a box (not opened yet) needs one tile whatever is inside
    expect(dropTile(item({ state: 'boxed' }), [5, 5], 6, 6, new Set(), [])).not.toBeNull();
  });

  it('maps the padded, mirrored plane back to the picture', () => {
    expect(pictureUv(0.5, 0.5, false)).toEqual([0.5, 0.5]);
    const [u] = pictureUv(0.2, 0.5, true);
    const [plain] = pictureUv(0.2, 0.5, false);
    expect(u).toBeCloseTo(1 - plain);
  });
});
