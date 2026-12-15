import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ankleDrift, checkGrid, fitSheet, frameAt, framePlane, frameUv, halfPath, readFit } from '../../shared/sheet.js';
import { animationConfig, halfSheet, inspectSheet } from './sheets.js';
import { avatarSpec } from './tools/avatarConfig.js';

const spec = (() => {
  const s = avatarSpec();
  return { canvas: s.canvas, anchor: s.anchor, pxPerM: s.pxPerM };
})();

describe('sheet fit (03d)', () => {
  it('puts the ankle on the anchor and the head at the avatar height', () => {
    const fit = fitSheet([[{ top: 100, groundX: 300, groundY: 700 }]], [634, 793], 1.8, spec);
    expect(fit.scale).toBeCloseTo(620 / 600);
    expect(300 * fit.scale + fit.dx).toBeCloseTo(400);
    expect(700 * fit.scale + fit.dy).toBeCloseTo(875);
    expect(875 - (100 * fit.scale + fit.dy)).toBeCloseTo(620);
    // a shorter avatar gets a smaller figure, feet in the same place
    const short = fitSheet([[{ top: 100, groundX: 300, groundY: 700 }]], [634, 793], 1.6, spec);
    expect(875 - (100 * short.scale + short.dy)).toBeCloseTo((620 * 1.6) / 1.8);
  });

  it('a frame on the template is the still avatar plane', () => {
    const fit = { scale: 1, dx: 0, dy: 0, frame: [800, 1000] as [number, number] };
    const p = framePlane(fit, spec);
    expect(p.height).toBeCloseTo((1000 / 620) * 1.8);
    expect(p.offsetY).toBeCloseTo((875 - 500) / spec.pxPerM);
    expect(p.offsetX).toBeCloseTo(0);
  });

  it('checks the grid, allowing a few stray pixels on legacy sheets', () => {
    expect(checkGrid(6400, 8000, 8, 8, 120)).toEqual({ frame: [800, 1000] });
    expect(checkGrid(5080, 6354, 8, 8, 120)).toEqual({ frame: [635, 794.25] });
    expect('error' in checkGrid(6400, 8000, 3, 4, 120)).toBe(true); // a walk sheet read as idle
    expect('error' in checkGrid(400, 500, 8, 8, 120)).toBe(true);
  });

  it('measures how far the feet rise or sink, in canvas px', () => {
    const fit = { scale: 2, dx: 0, dy: 0, frame: [100, 100] as [number, number] };
    const marks = [50, 52, 54].map((groundY, i) => ({ top: 0, groundX: 10 + i * 20, groundY }));
    expect(ankleDrift(marks, fit)).toBe(4);
  });

  it('puts every row on the down row baseline, keeping the motion inside a row', () => {
    const row = (y: number) => [0, 4, 0].map((b) => ({ top: y - 600, groundX: 300, groundY: y - b }));
    const fit = fitSheet([row(720), row(675)], [634, 793], 1.8, spec);
    expect(fit.rows![0]).toEqual([0, 0]);
    expect(fit.rows![1][1]).toBe(Math.round(45 * fit.scale));
    const lifted = framePlane(fit, spec, 1).offsetY - framePlane(fit, spec, 0).offsetY;
    expect(lifted).toBeCloseTo((-Math.round(45 * fit.scale)) / spec.pxPerM);
  });

  it('plays frames: idle ping-pongs, walk loops, uv windows per cell', () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => frameAt(n / 4, 4, 3, true))).toEqual([0, 1, 2, 1, 0, 1]);
    expect([0, 7, 8].map((n) => frameAt(n / 12, 12, 8, false))).toEqual([0, 7, 0]);
    expect(frameUv(2, 0, 8, 8)).toEqual({ repeat: [0.125, 0.125], offset: [0.25, 0.875] });
  });

  it('reads a stored fit and refuses junk', () => {
    expect(readFit({ scale: 1.2, dx: 3, dy: 4, frame: [634, 793] })).toEqual({ scale: 1.2, dx: 3, dy: 4, frame: [634, 793] });
    expect(readFit({ scale: -1, dx: 0, dy: 0, frame: [1, 1] })).toBeNull();
    expect(readFit('x')).toBeNull();
  });
});

describe('importing sheets (03d)', () => {
  it('fits the legacy munz walk once, feet planted', async () => {
    const png = readFileSync('assets-src/animations/munz-legacy/walk.png');
    const r = await inspectSheet(png, 'walk', 1.8);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect([r.cols, r.rows]).toEqual([8, 8]);
    expect(r.fit!.frame[0]).toBeCloseTo(635);
    expect(r.drift).toBeLessThan(40);
  }, 30000);

  it('fits the legacy idle', async () => {
    const r = await inspectSheet(readFileSync('assets-src/animations/munz-legacy/idle.png'), 'idle', 1.8);
    expect(r.ok).toBe(true);
    expect([r.cols, r.rows]).toEqual([3, 4]);
  }, 30000);

  it('refuses a sheet without transparency or with the wrong grid', async () => {
    const flat = await sharp({ create: { width: 2400, height: 4000, channels: 3, background: '#888' } }).png().toBuffer();
    expect((await inspectSheet(flat, 'idle', 1.8)).errors).toContain('needs a transparent background');
    const empty = await sharp({ create: { width: 2400, height: 4000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    expect((await inspectSheet(empty, 'idle', 1.8)).errors).toContain('no figure in the first down frame');
    expect((await inspectSheet(empty, 'walk', 1.8)).ok).toBe(false);
  }, 30000);
});

describe('the half-size sheet the room loads (03p)', () => {
  it('halves every frame, pads it clear and stays under the GPU limit', async () => {
    const png = readFileSync('assets-src/animations/munz-legacy/walk.png');
    const half = await halfSheet(png, 8, 8);
    const { pad_px: pad } = animationConfig().half_sheet;
    expect(half.width).toBe(8 * (Math.round(5080 / 8 / 2) + 2 * pad));
    expect(half.height).toBe(8 * (Math.round(6354 / 8 / 2) + 2 * pad));
    expect(Math.max(half.width, half.height)).toBeLessThanOrEqual(4096);
    expect(half.webp.length).toBeLessThan(png.length / 4);
    // the padding between frames is clear
    const { data, info } = await sharp(half.webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const cw = half.width / 8;
    for (let y = 0; y < info.height; y += 7) {
      for (const x of [cw - 1, cw, 3 * cw - 2, 3 * cw + 1]) expect(data[(y * info.width + x) * 4 + 3]).toBe(0);
    }
  }, 60000);

  it('names the light copy beside the original', () => {
    expect(halfPath('u/animations/abc.png')).toBe('u/animations/abc.half.webp');
  });
});
