import { describe, expect, it } from 'vitest';
import { bestMatch, cardSize, clampSize, footprint, footprintCenter, footprintTiles, nameKey, nameSimilarity, nextRotation } from './objects.js';

describe('objects (03f)', () => {
  it('covers whole tiles, at least one, swapped by a quarter turn', () => {
    expect(footprint([0.45, 0.28, 0.7], 0)).toEqual([1, 1]);
    expect(footprint([2.1, 0.9, 0.8], 0)).toEqual([3, 1]);
    expect(footprint([2.1, 0.9, 0.8], 90)).toEqual([1, 3]);
    expect(footprint([1.02, 1, 0.7], 0)).toEqual([1, 1]);
    expect(footprintTiles([2, 3], [2, 1, 1], 0)).toEqual([[2, 3], [3, 3]]);
    expect(footprintCenter([2, 3], [2, 1, 1], 0)).toEqual([3, 3.5]);
  });

  it('turns in quarter steps', () => {
    expect([0, 90, 180, 270].map(nextRotation)).toEqual([90, 180, 270, 0]);
  });

  it('clamps sizes from the agent', () => {
    expect(clampSize([0.01, 9, 'x'], 0.05, 3)).toEqual([0.05, 3, 0.5]);
    expect(clampSize(null, 0.05, 3)).toEqual([0.5, 0.5, 0.5]);
  });

  it('matches names closely enough to reuse, not loosely', () => {
    expect(nameKey('My Leather Suitcases!')).toBe('leather suitcase');
    expect(nameKey('air max 12s')).toBe('air max 12s');
    expect(nameSimilarity('a leather suitcase', 'leather suitcases')).toBe(1);
    expect(nameSimilarity('leather suitcase', 'red suitcase')).toBeLessThan(0.8);
    const lib = [{ name: 'leather suitcase' }, { name: 'floor lamp' }];
    expect(bestMatch('the leather suitcase', lib, 0.8)).toEqual({ name: 'leather suitcase' });
    expect(bestMatch('blue suitcase', lib, 0.8)).toBeNull();
  });

  it('sizes the card from the real height and the top seen from above', () => {
    const tilt = (33 * Math.PI) / 180;
    const c = cardSize([0.5, 0.5, 1], 0, 0.8, tilt);
    const screenH = Math.cos(tilt) + (1 / Math.SQRT2) * Math.sin(tilt);
    expect(c.height * Math.cos(tilt)).toBeCloseTo(screenH);
    expect(c.width).toBeCloseTo(screenH * 0.8);
  });
});
