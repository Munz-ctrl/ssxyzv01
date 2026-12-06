import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { footprintTiles } from '../../../shared/objects.js';
import { tileKey } from '../../../shared/walk.js';
import { fits, itemPrice, objectConfig, planObject, trimCutout } from './makeObject.js';

describe('makeObject (03f)', () => {
  const library = [
    { id: 'obj_suitcase', name: 'leather suitcase' },
    { id: 'obj_lamp', name: 'floor lamp' },
  ];

  it('reuses a shared object for a close typed or rewarded request', () => {
    expect(planObject({ name: 'leather suitcases', clean_photo: false }, false, library, 0.8)).toEqual({ kind: 'reuse', objectId: 'obj_suitcase' });
    expect(planObject({ name: 'red suitcase', clean_photo: false }, false, library, 0.8)).toEqual({ kind: 'generate' });
  });

  it("never matches a player's own photo to the library; a clean photo is only cut out", () => {
    expect(planObject({ name: 'leather suitcase', clean_photo: false }, true, library, 0.8)).toEqual({ kind: 'generate' });
    expect(planObject({ name: 'leather suitcase', clean_photo: true }, true, library, 0.8)).toEqual({ kind: 'cutout' });
  });

  it('fits a footprint inside the room, off other objects, with no wall through it', () => {
    const taken = new Set([tileKey([2, 2])]);
    expect(fits(footprintTiles([0, 0], [0.5, 0.5, 0.5], 0), 6, 6, taken, [])).toBe(true);
    expect(fits(footprintTiles([2, 2], [0.5, 0.5, 0.5], 0), 6, 6, taken, [])).toBe(false);
    expect(fits(footprintTiles([5, 0], [2, 0.5, 0.5], 0), 6, 6, taken, [])).toBe(false); // off the edge
    // a sofa across a wall segment between tiles (3, 0) and (4, 0)
    expect(fits(footprintTiles([3, 0], [2, 0.5, 0.5], 0), 6, 6, new Set(), [[4, 0, 'z']])).toBe(false);
    expect(fits(footprintTiles([3, 0], [2, 0.5, 0.5], 90), 6, 6, new Set(), [[4, 0, 'z']])).toBe(true);
  });

  it('trims the cutout to what is opaque', async () => {
    const png = await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await sharp({ create: { width: 20, height: 40, channels: 4, background: '#c49a6c' } }).png().toBuffer(), left: 30, top: 10 }])
      .png()
      .toBuffer();
    const { png: out, aspect } = await trimCutout(png, 24);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([28, 48]); // 4 px of air each side
    expect(aspect).toBeCloseTo(28 / 48);
  });

  it('reads its config and the item price', () => {
    expect(objectConfig().generate.prompt).toContain('{subject}');
    expect(itemPrice()).toBeGreaterThan(0);
  });
});
