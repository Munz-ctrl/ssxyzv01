// Sprite sheets (docs/ANIMATION.md): the grid of a sheet, the one-time fit that puts every frame
// on the avatar canvas, and where a frame's plane sits in the room. Pure math, shared by the
// importer (api) and the room (client).

export type SheetKind = 'idle' | 'walk' | 'custom';

export interface Fit {
  scale: number; // source frame px -> avatar canvas px
  dx: number; // canvas px of the frame's left edge
  dy: number; // canvas px of the frame's top edge
  frame: [number, number]; // source frame size, px (may be fractional on a legacy sheet)
  rows?: [number, number][]; // per row: canvas px added to (dx, dy) so every row stands on the same line
}

export interface FigureMark {
  top: number; // top of the head in the frame, px
  groundX: number; // ankle center, px
  groundY: number;
}

export const GRIDS: Record<Exclude<SheetKind, 'custom'>, { cols: number; rows: number }> = {
  idle: { cols: 3, rows: 4 },
  walk: { cols: 8, rows: 8 },
};

export interface SheetSpec {
  canvas: [number, number]; // 800 x 1000
  anchor: [number, number]; // (400, 875)
  pxPerM: number; // 620 / 1.8
}

// Checks the sheet grid. A sheet on the template is exact; a legacy one may carry a few stray
// pixels past the last cell (the Munz walk is 5080 wide for 8 frames of 634), so up to
// cols - 1 / rows - 1 extra pixels are allowed. Returns the frame size or an error line.
export function checkGrid(width: number, height: number, cols: number, rows: number, minFrame: number): { frame: [number, number] } | { error: string } {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > 16 || rows > 8) return { error: 'bad grid' };
  const fw = width / cols;
  const fh = height / rows;
  if (fw < minFrame || fh < minFrame) return { error: `frames are ${Math.floor(fw)} x ${Math.floor(fh)} px, too small` };
  const aspect = fh / fw;
  if (aspect < 1.05 || aspect > 1.6) return { error: `frames are ${Math.floor(fw)} x ${Math.floor(fh)} px, not portrait cells. wrong grid?` };
  return { frame: [fw, fh] };
}

const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

// One scale for the whole sheet, from the first frame of the `down` row: its ankle point goes on
// the canvas anchor and its head lands at the avatar's real height. Per-frame fitting would flatten
// the bob of a walk, so it is never done. Hand-made sheets do not always put every direction on the
// same baseline (the Munz walk rows sit up to 45 px apart), so each row also gets one offset that
// moves its median ankle onto the down row's: the frames inside a row keep their own motion.
// `rows` = the marks of every row, row 0 first; rows with no marks get no offset.
export function fitSheet(rows: FigureMark[][], frame: [number, number], heightM: number, spec: SheetSpec): Fit {
  const mark = rows[0]?.[0];
  const standing = mark ? mark.groundY - mark.top : 0;
  if (!mark || standing <= 0) throw new Error('no figure in the first frame');
  const scale = (heightM * spec.pxPerM) / standing;
  const fit: Fit = { scale, dx: spec.anchor[0] - mark.groundX * scale, dy: spec.anchor[1] - mark.groundY * scale, frame };
  if (rows.length > 1) {
    const [bx, by] = [median(rows[0].map((m) => m.groundX)), median(rows[0].map((m) => m.groundY))];
    fit.rows = rows.map((marks) =>
      marks.length ? [Math.round((bx - median(marks.map((m) => m.groundX))) * scale), Math.round((by - median(marks.map((m) => m.groundY))) * scale)] : [0, 0],
    );
  }
  return fit;
}

// How far the feet rise or sink inside a row after the fit, in canvas px. A walk lifts a heel a
// little; a sheet drawn off its grid floats a lot. Side to side is left out: a stride moves the
// center of the feet by design.
export function ankleDrift(marks: FigureMark[], fit: Fit): number {
  if (marks.length < 2) return 0;
  const base = median(marks.map((m) => m.groundY));
  return Math.max(...marks.map((m) => Math.abs(m.groundY - base) * fit.scale));
}

// The plane for one frame, relative to the feet, in meters (x right, y up). The still avatar
// covers the whole canvas; a fitted frame covers its own part of it.
export function framePlane(fit: Fit, spec: SheetSpec, row = 0) {
  const mpp = 1 / spec.pxPerM;
  const [ox, oy] = fit.rows?.[row] ?? [0, 0];
  const w = fit.frame[0] * fit.scale;
  const h = fit.frame[1] * fit.scale;
  const cx = fit.dx + ox + w / 2;
  const cy = fit.dy + oy + h / 2;
  return { width: w * mpp, height: h * mpp, offsetX: (cx - spec.anchor[0]) * mpp, offsetY: (spec.anchor[1] - cy) * mpp };
}

// Texture window for frame `col` of row `row` (three's uv: origin bottom left).
export function frameUv(col: number, row: number, cols: number, rows: number) {
  return { repeat: [1 / cols, 1 / rows] as [number, number], offset: [col / cols, 1 - (row + 1) / rows] as [number, number] };
}

// Which frame plays at time t (seconds). Idle ping-pongs (0 1 2 1 0 ...), walk loops.
export function frameAt(t: number, fps: number, frames: number, pingPong: boolean): number {
  const n = Math.floor(Math.max(0, t) * fps);
  if (!pingPong || frames < 3) return n % frames;
  const cycle = frames * 2 - 2;
  const k = n % cycle;
  return k < frames ? k : cycle - k;
}

export function readFit(value: unknown): Fit | null {
  const v = value as Partial<Fit> | null;
  if (!v || typeof v !== 'object') return null;
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  if (!ok(v.scale) || !ok(v.dx) || !ok(v.dy) || !Array.isArray(v.frame) || !ok(v.frame[0]) || !ok(v.frame[1]) || v.scale! <= 0) return null;
  const fit: Fit = { scale: v.scale!, dx: v.dx!, dy: v.dy!, frame: [v.frame[0], v.frame[1]] };
  if (Array.isArray(v.rows) && v.rows.length <= 8 && v.rows.every((r) => Array.isArray(r) && ok(r[0]) && ok(r[1]))) fit.rows = v.rows.map((r) => [r[0], r[1]]);
  return fit;
}

// The half-size WebP stored beside a published sheet (03p). The room loads this one.
export const halfPath = (sheetPath: string) => sheetPath.replace(/\.png$/i, '') + '.half.webp';
