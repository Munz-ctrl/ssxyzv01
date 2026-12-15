import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ankleDrift, checkGrid, fitSheet, GRIDS, type Fit, type FigureMark, type SheetKind } from '../../shared/sheet.js';
import { avatarSpec } from './tools/avatarConfig.js';
import { measureFigure } from './tools/normalizeAvatar.js';

// The sheet importer (brief 03d): checks a sheet's size, grid and alpha, fits it once from the
// first `down` frame, and measures how far the ankle drifts across that row.

export interface AnimationConfig {
  idle: { fps: number; frames: number; rows: string[]; ping_pong: boolean };
  walk: { fps: number; frames: number; rows: string[]; speed_m_per_s: number };
  sheet: { max_bytes: number; min_frame_px: number; max_ankle_drift_px: number };
  half_sheet: { scale: number; pad_px: number; quality: number };
}

let config: AnimationConfig | null = null;
export function animationConfig(): AnimationConfig {
  config ??= JSON.parse(readFileSync(join(process.cwd(), 'config', 'animation.json'), 'utf8')) as AnimationConfig;
  return config;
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
  drift: number; // canvas px
}

export function gridFor(kind: SheetKind, cols?: unknown, rows?: unknown): { cols: number; rows: number } {
  if (kind !== 'custom') return GRIDS[kind];
  return { cols: Number(cols), rows: Number(rows) };
}

// Copies one cell out of the decoded sheet into its own RGBA buffer.
function cell(data: Buffer, width: number, x0: number, y0: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * width + x0) * 4;
    out.set(data.subarray(from, from + w * 4), y * w * 4);
  }
  return out;
}

export async function inspectSheet(png: Buffer, kind: SheetKind, heightM: number, opts: { cols?: unknown; rows?: unknown; fps?: unknown } = {}): Promise<SheetReport> {
  const c = animationConfig();
  const { cols, rows } = gridFor(kind, opts.cols, opts.rows);
  const fps = kind === 'custom' ? Number(opts.fps) || 8 : c[kind].fps;
  const report: SheetReport = { ok: false, errors: [], warnings: [], width: 0, height: 0, cols, rows, fps, fit: null, drift: 0 };
  if (png.length > c.sheet.max_bytes) {
    report.errors.push('file is too big (20 mb max)');
    return report;
  }

  let img: { data: Buffer; info: sharp.OutputInfo };
  try {
    const meta = await sharp(png).metadata();
    if (meta.format !== 'png') report.errors.push('needs a png');
    if (!meta.hasAlpha) report.errors.push('needs a transparent background');
    if (report.errors.length) return report;
    img = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch {
    report.errors.push('could not read the image');
    return report;
  }
  const { width, height } = img.info;
  report.width = width;
  report.height = height;

  const grid = checkGrid(width, height, cols, rows, c.sheet.min_frame_px);
  if ('error' in grid) {
    report.errors.push(grid.error);
    return report;
  }
  const [fw, fh] = grid.frame;
  if (!Number.isInteger(fw) || !Number.isInteger(fh)) report.warnings.push(`sheet is ${width} x ${height}, not a whole number of cells: frames read as ${Math.floor(fw)} x ${Math.floor(fh)}`);

  // every cell: the scale comes from the first down frame, each row's baseline from its own frames
  const w = Math.floor(fw);
  const h = Math.floor(fh);
  const marks: FigureMark[][] = [];
  for (let r = 0; r < rows; r++) {
    marks.push([]);
    for (let k = 0; k < cols; k++) {
      const first = r === 0 && k === 0;
      try {
        const f = measureFigure(cell(img.data, width, Math.round(k * fw), Math.round(r * fh), w, h), w, h, 4);
        if (first && f.transparentShare < 0.05) report.errors.push('first frame has no transparent background');
        marks[r].push({ top: f.top, groundX: f.groundX, groundY: f.groundY });
      } catch {
        if (first) report.errors.push('no figure in the first down frame');
        else report.warnings.push(`row ${r + 1} frame ${k + 1} is empty`);
      }
    }
  }
  if (report.errors.length) return report;

  const spec = avatarSpec();
  report.fit = fitSheet(marks, [fw, fh], heightM, { canvas: spec.canvas, anchor: spec.anchor, pxPerM: spec.pxPerM });
  report.drift = Math.round(Math.max(...marks.map((m) => ankleDrift(m, report.fit!))));
  if (report.drift > c.sheet.max_ankle_drift_px) report.warnings.push(`the feet rise or sink ${report.drift} px inside a row: check they stay planted`);

  // a figure that fills the cell gets cut off at the edges once it moves
  if (marks.flat().some((m) => m.top < 2)) report.warnings.push('a head touches the top of its cell');
  report.ok = true;
  return report;
}

// The copy the room loads (03p): every frame at half size, with pad_px of clear space around it so
// the GPU's smaller mip levels never mix in the next frame, as one WebP. A full walk sheet would
// take about 205 MB of GPU memory; this one about a quarter of that. The original stays for later.
export async function halfSheet(png: Buffer, cols: number, rows: number): Promise<{ webp: Buffer; width: number; height: number }> {
  const { scale, pad_px: pad, quality } = animationConfig().half_sheet;
  const img = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = img.info;
  const fw = width / cols;
  const fh = height / rows;
  const w = Math.floor(fw);
  const h = Math.floor(fh);
  const iw = Math.round(fw * scale);
  const ih = Math.round(fh * scale);
  const cw = iw + 2 * pad;
  const ch = ih + 2 * pad;
  const outW = cw * cols;
  const outH = ch * rows;
  const out = Buffer.alloc(outW * outH * 4); // all clear
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const x0 = Math.min(Math.round(k * fw), width - w);
      const y0 = Math.min(Math.round(r * fh), height - h);
      const small = await sharp(Buffer.from(cell(img.data, width, x0, y0, w, h)), { raw: { width: w, height: h, channels: 4 } })
        .resize(iw, ih, { fit: 'fill' })
        .raw()
        .toBuffer();
      for (let y = 0; y < ih; y++) small.copy(out, ((r * ch + pad + y) * outW + k * cw + pad) * 4, y * iw * 4, (y + 1) * iw * 4);
    }
  }
  const webp = await sharp(out, { raw: { width: outW, height: outH, channels: 4 } }).webp({ quality, alphaQuality: 100, effort: 4 }).toBuffer();
  return { webp, width: outW, height: outH };
}
