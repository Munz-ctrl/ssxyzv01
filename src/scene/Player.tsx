import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BackSide,
  CanvasTexture,
  type Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from 'three';
import anim from '../../config/animation.json';
import { frameAt, framePlane, frameUv, type Fit } from '../../shared/sheet';
import { along, besideTile, destination, facing4, facing8, findPath, smoothPath, tileAt, type Facing4, type Facing8, type Grid, type Point, type Tile } from '../../shared/walk';
import { arrive as arriveSound, drop as dropSound, glitch as glitchSound, lift as liftSound, walkStart } from '../lib/sfx';
import { watchAnimation } from '../lib/perf';
import { isAwake, pressedAvatar, pressedObject, pulseStep, wake } from './activity';
import { AVATAR, avatarPlane, project, ROOM, tileCenter, YAW } from './camera';

// The player in the room (brief 03d): where it stands, how it gets somewhere, and how it looks
// while it does. Without a walk sheet a move glitches along the path; with one the avatar walks it.
// Both go at walk speed. Idle and walk sheets play when they exist; otherwise the
// still PNG. Same feet anchor and 3D shadow either way.
// 03y: the glitch move travels the path too (no teleport), and a focused avatar gets an outline
// that follows its cutout.

export interface Sheet {
  url: string;
  cols: number;
  rows: number;
  fps: number;
  fit: Fit;
  pad?: number; // 03p: clear px around each frame in this file (the half-size WebP has some); 0 = none
}

export interface Sheets {
  idle?: Sheet;
  walk?: Sheet;
}

const SPEC = {
  canvas: AVATAR.canvas_px as [number, number],
  anchor: AVATAR.anchor_px as [number, number],
  pxPerM: AVATAR.person_height_px / AVATAR.person_height_m,
};
const G = anim.glitch;

// room meters (centred) <-> grid units (tile (i, j) spans [i, i + 1]), for the straight-line checks
const toGrid = ([x, z]: [number, number]): Point => [x + ROOM.width / 2, z + ROOM.depth / 2];
const fromGrid = ([x, z]: Point): [number, number] => [x - ROOM.width / 2, z - ROOM.depth / 2];

// Screen direction (x right, y down) of a step on the floor.
export function screenStep(dx: number, dz: number): [number, number] {
  const [sx, sy] = project([dx, 0, dz]);
  return [sx, -sy];
}

// Mutable, read every frame by the avatar, the camera and the tap handler. React only hears about
// the tile it stands on (walls cut away by it).
export class Walker {
  tile: Tile;
  pos: [number, number];
  points: [number, number][] = []; // the straight legs being walked, starting where the move began
  goal: Tile;
  private grid: Grid | null = null;
  dist = 0;
  moving = false;
  facing8: Facing8 = 'down';
  facing4: Facing4 = 'down';
  walkT = 0; // seconds into the walk loop
  // No walk sheet: the move still travels the path at walk speed, glitching the whole way (03y),
  // then settles on arrival.
  glitchy = false;
  glitchT0 = 0;
  settle: number | null = null; // when the glitch move arrived
  selected = false; // the avatar is focused: outline on (03y)
  arrive: (() => void) | null = null; // runs once when the move ends (open the object walked to)
  onTile: (t: Tile) => void = () => {};

  constructor(tile: Tile) {
    this.tile = tile;
    this.goal = tile;
    this.pos = tileCenter(...tile);
  }

  // The tile under the walker: a new path starts there, from wherever it is on its leg.
  private from(grid: Grid): Tile {
    if (!this.moving) return this.tile;
    return tileAt(grid, toGrid(this.pos));
  }

  go(grid: Grid, tapped: Tile, canWalk: boolean, then: (() => void) | null = null) {
    const start = this.from(grid);
    const goal = destination(grid, start, tapped);
    this.send(grid, start, goal, canWalk, then);
  }

  // Walk (or glitch) to stand beside an object, then face it and run `then`.
  goBeside(grid: Grid, object: Tile, canWalk: boolean, then: () => void) {
    const start = this.from(grid);
    const goal = besideTile(grid, start, object);
    if (!goal) return;
    const face = () => {
      const [ox, oz] = tileCenter(...object);
      const [dx, dy] = screenStep(ox - this.pos[0], oz - this.pos[1]);
      this.facing8 = facing8(dx, dy);
      this.facing4 = facing4(dx, dy);
      then();
    };
    this.send(grid, start, goal, canWalk, face);
  }

  private send(grid: Grid, start: Tile, goal: Tile, canWalk: boolean, then: (() => void) | null) {
    const path = findPath(grid, start, goal);
    if (!path) return;
    this.arrive = then;
    // mid-leg with nowhere new to go, it still steps back to the middle of its tile
    const route: Tile[] = this.moving && !path.length ? [start] : path;
    if (!route.length) {
      this.moving = false;
      this.finish();
      return;
    }
    const wasMoving = this.moving;
    const now = performance.now();
    if (!canWalk && !(wasMoving && this.glitchy)) this.glitchT0 = now;
    if (!wasMoving) (canWalk ? walkStart : glitchSound)();
    this.glitchy = !canWalk;
    this.settle = null;
    // straight from where the avatar is, cutting every corner the walls and items allow (03y2)
    const legs = smoothPath(grid, [toGrid(this.pos), ...route.map(([i, j]) => [i + 0.5, j + 0.5] as Point)], anim.walk.clearance_m);
    this.points = legs.map(fromGrid);
    this.goal = route[route.length - 1];
    this.grid = grid;
    this.dist = 0;
    this.moving = true;
  }

  private finish() {
    const moved = this.moving;
    this.moving = false;
    if (moved) {
      arriveSound();
      if (this.glitchy) this.settle = performance.now();
    }
    const done = this.arrive;
    this.arrive = null;
    done?.();
  }

  // Advances one frame. Returns true while something is still moving.
  step(dt: number, now: number): boolean {
    if (this.settle !== null && now - this.settle >= G.settle_ms) this.settle = null;
    if (!this.moving) return this.settle !== null;
    this.dist += anim.walk.speed_m_per_s * dt;
    this.walkT += dt;
    const { at, seg, done } = along(this.points, this.dist);
    const [ax, az] = this.points[seg];
    const [bx, bz] = this.points[seg + 1] ?? this.points[seg];
    const [dx, dy] = screenStep(bx - ax, bz - az);
    if (dx || dy) {
      this.facing8 = facing8(dx, dy);
      this.facing4 = facing4(dx, dy);
    }
    this.pos = at;
    if (done) {
      this.setTile(this.goal);
      this.walkT = 0;
      this.finish();
      return true;
    }
    if (this.grid) this.setTile(tileAt(this.grid, toGrid(at))); // the tile underfoot (walls cut away by it)
    return true;
  }

  private setTile(t: Tile) {
    if (t[0] === this.tile[0] && t[1] === this.tile[1]) return;
    this.tile = t;
    this.onTile(t);
  }

  // 0 = clear, 1 = fully broken up; and how visible the avatar is, during a glitch move
  // While a glitch move travels: the same RGB split, scanline jitter and flicker as before, ramped
  // in over out_ms and held (with a little noise) all the way; on arrival it settles to clear.
  look(now: number): { glitch: number; opacity: number } {
    if (this.moving && this.glitchy) {
      const p = Math.min(1, (now - this.glitchT0) / G.out_ms);
      const flicker = Math.random() < 0.3 ? 0.35 : 1;
      return { glitch: p * (0.7 + Math.random() * 0.3), opacity: 1 - p + p * flicker };
    }
    if (this.settle !== null) {
      const p = Math.min(1, (now - this.settle) / G.settle_ms);
      return { glitch: 0.4 * (1 - p), opacity: 1 };
    }
    return { glitch: 0, opacity: 1 };
  }
}

// The avatar sprite: a texture window (a sheet cell or the whole PNG) with the glitch built in:
// RGB split, scanline jitter and flicker. Discards near-clear pixels like alphaTest did.
// 03y: no box around it. Samples stay half a texel inside their cell (no bleed from the next
// frame), the last two texels of the plane fade out (no line along its border), and the outline
// is a soft white stroke around the alpha edge of the cutout, only while the avatar is focused.
function spriteMaterial(map: Texture) {
  return new ShaderMaterial({
    transparent: true,
    toneMapped: false,
    uniforms: {
      map: { value: map },
      uvOffset: { value: [0, 0] },
      uvRepeat: { value: [1, 1] },
      texel: { value: [1 / 800, 1 / 1000] }, // one texel, in frame uv
      pad: { value: [0, 0] }, // the clear border around each frame, in cell uv (03p)
      premult: { value: 0 }, // 1 = the texture holds premultiplied color (mipmapped sheets)
      outline: { value: 0 }, // 0 = none, 1 = full stroke
      glitch: { value: 0 },
      seed: { value: 0 },
      opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec2 uvOffset;
      uniform vec2 uvRepeat;
      uniform vec2 texel;
      uniform vec2 pad;
      uniform float premult;
      uniform float outline;
      uniform float glitch;
      uniform float seed;
      uniform float opacity;
      varying vec2 vUv;
      float rnd(float x) { return fract(sin(x * 91.31 + seed * 17.13) * 43758.5453); }
      vec4 cell(vec2 uv) {
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
        vec2 inset = clamp(uv, texel * 0.5, 1.0 - texel * 0.5);
        vec4 t = texture2D(map, uvOffset + (pad + inset * (1.0 - 2.0 * pad)) * uvRepeat);
        if (premult > 0.5) t.rgb /= max(t.a, 1e-4);
        return t;
      }
      void main() {
        vec2 uv = vUv;
        float band = floor(uv.y * 26.0);
        uv.x += (rnd(band) - 0.5) * 0.16 * glitch * step(0.6, rnd(band + 7.0));
        float split = 0.03 * glitch;
        vec4 c = cell(uv);
        vec4 r = cell(uv + vec2(split, 0.0));
        vec4 b = cell(uv - vec2(split, 0.0));
        float a = max(c.a, max(r.a, b.a) * glitch);
        float scan = 1.0 - glitch * 0.45 * step(0.5, fract(vUv.y * 70.0 + seed));
        vec3 col = mix(c.rgb, vec3(r.r, c.g, b.b), glitch);
        // the stroke: the most opaque neighbour on two rings around this pixel, outside the figure
        float ring = 0.0;
        if (outline > 0.001) {
          for (int i = 0; i < 16; i++) {
            float t = float(i) * 0.3927;
            vec2 o = vec2(cos(t), sin(t)) * texel * 7.0;
            ring = max(ring, max(cell(uv + o).a, cell(uv + o * 0.5).a));
          }
          ring = smoothstep(0.15, 0.6, ring) * (1.0 - smoothstep(0.05, 0.5, c.a)) * outline * 0.85;
        }
        col = mix(col, vec3(1.0), ring / max(ring + a, 1e-4));
        a = max(a, ring);
        // fade out the last two texels of the plane so its border never draws
        vec2 edge = min(vUv, 1.0 - vUv) / (texel * 2.0);
        a *= clamp(min(edge.x, edge.y), 0.0, 1.0);
        a *= opacity * scan;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }
    `,
  });
}

// The still PNG: no mipmaps, a smaller level would mix in its clear border (faint lines).
function useSheetTexture(url: string) {
  const t = useLoader(TextureLoader, url);
  if (t.generateMipmaps || t.colorSpace !== SRGBColorSpace) {
    t.colorSpace = SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = LinearFilter;
    t.needsUpdate = true;
  }
  return t;
}

// A sprite sheet, loaded in the background (03p): the room never waits for it, and the walk sheet
// only starts once the room is up. Never bigger than the GPU allows (a smaller copy instead). A
// sheet with clear padding between frames gets mipmaps (no shimmer on a small avatar), with
// premultiplied color so the smaller levels do not darken the edges.
const sheetCache = new Map<string, Promise<Texture>>();
function loadSheet(url: string, maxSize: number, mipmaps: boolean): Promise<Texture> {
  const key = `${url}|${maxSize}|${mipmaps}`;
  let hit = sheetCache.get(key);
  if (!hit) {
    hit = new TextureLoader().loadAsync(url).then((t) => {
      const img = t.image as HTMLImageElement;
      const k = Math.min(1, maxSize / Math.max(img.width, img.height));
      let tex: Texture = t;
      if (k < 1) {
        const c = document.createElement('canvas');
        c.width = Math.floor(img.width * k);
        c.height = Math.floor(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        t.dispose();
        tex = new CanvasTexture(c);
      }
      tex.userData.scale = k; // the frames' padding shrank with it
      tex.colorSpace = SRGBColorSpace;
      tex.generateMipmaps = mipmaps;
      tex.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
      tex.premultiplyAlpha = mipmaps;
      tex.needsUpdate = true;
      return tex;
    });
    hit.catch(() => sheetCache.delete(key));
    sheetCache.set(key, hit);
  }
  return hit;
}

function useLazySheet(sheet: Sheet | undefined, start: boolean): Texture | null {
  const maxSize = useThree((s) => s.gl.capabilities.maxTextureSize);
  const invalidate = useThree((s) => s.invalidate);
  const [tex, setTex] = useState<{ url: string; t: Texture } | null>(null);
  const url = sheet?.url;
  const mipmaps = (sheet?.pad ?? 0) > 0;
  useEffect(() => {
    if (!url || !start) return;
    let live = true;
    loadSheet(url, maxSize, mipmaps)
      .then((t) => {
        if (!live) return;
        setTex({ url, t });
        invalidate();
      })
      .catch(() => {}); // the still PNG and the glitch move stay
    return () => {
      live = false;
    };
  }, [url, start, maxSize, mipmaps, invalidate]);
  return tex && tex.url === url ? tex.t : null;
}

const OUTLINE_IN = 6; // how fast the outline eases in and out, per second
const OUTLINE_PERIOD_MS = 420 * 2 * Math.PI;
// one texel in frame uv, and the clear border around a frame in cell uv
const cellOf = (t: Texture, cols = 1, rows = 1, pad = 0) => {
  const img = t.image as { width?: number; height?: number } | undefined;
  const [cw, ch] = [(img?.width || 800) / cols, (img?.height || 1000) / rows];
  pad *= (t.userData.scale as number | undefined) ?? 1;
  // a sheet drawn smaller than its file (the GPU size cap) keeps the same share of padding
  return { texel: [1 / Math.max(1, cw - 2 * pad), 1 / Math.max(1, ch - 2 * pad)] as [number, number], pad: [pad / cw, pad / ch] as [number, number] };
};

const STILL = avatarPlane();
// a faster walk plays the sheet faster, so the feet keep pace with the floor (03y2)
const WALK_PLAYBACK = anim.walk.speed_m_per_s / anim.walk.sheet_speed_m_per_s;

// The avatar: the still PNG, or the idle / walk sheet once it has loaded. Feet on the walker.
// `onWalk`: whether the walk sheet is ready (until then a move glitches).
export function PlayerSprite({ url, sheets, walker, onWalk }: { url: string; sheets: Sheets; walker: Walker; onWalk?: (ready: boolean) => void }) {
  const still = useSheetTexture(url);
  // the walk sheet waits until the room has drawn and the browser is idle (03p)
  const [roomUp, setRoomUp] = useState(false);
  useEffect(() => {
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = ric(() => setRoomUp(true));
    return () => cancel(id);
  }, []);
  const idleTex = useLazySheet(sheets.idle, true);
  const walkTex = useLazySheet(sheets.walk, roomUp);
  const walkReady = !!sheets.walk && !!walkTex;
  const reportWalk = useRef(onWalk);
  reportWalk.current = onWalk;
  useEffect(() => reportWalk.current?.(walkReady), [walkReady]);
  const material = useMemo(() => spriteMaterial(still), [still]);
  useEffect(() => () => material.dispose(), [material]);
  const group = useRef<Group>(null);
  const mesh = useRef<Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const outline = useRef(0);
  const glowWave = useRef(0.5);
  const nextIdle = useRef(0);
  useEffect(() => watchAnimation('walk', () => walker.moving || walker.settle !== null), [walker]);
  useEffect(() => () => window.clearTimeout(nextIdle.current), []);

  useFrame((_, delta) => {
    const now = performance.now();
    const busy = walker.step(Math.min(delta, 1 / 20), now);
    if (busy) wake(now);
    // focused: a soft white stroke on the cutout, gently pulsing while the room is awake; a press
    // on the avatar shows it at once (03p)
    const want = walker.selected ? 1 : 0;
    outline.current += Math.sign(want - outline.current) * Math.min(Math.abs(want - outline.current), OUTLINE_IN * Math.min(delta, 0.1));
    const pressed = pressedAvatar(now);
    const wave = pulseStep(glowWave.current, now, OUTLINE_PERIOD_MS / 1000, delta);
    glowWave.current = wave.value;
    const pulse = Math.max(outline.current * (0.7 + 0.3 * (wave.value * 2 - 1)), pressed * 0.9);
    const outlineMoving = outline.current !== want || (outline.current > 0 && wave.moving) || pressed > 0;
    const g = group.current;
    const m = mesh.current;
    if (!g || !m) return;
    g.position.set(walker.pos[0], 0, walker.pos[1]);

    const walking = walker.moving && walkReady;
    const sheet = walking ? sheets.walk : idleTex ? sheets.idle : undefined;
    const sheetTex = walking ? walkTex : idleTex;
    const u = material.uniforms;
    if (sheet && sheetTex) {
      const rows = walking ? anim.walk.rows : anim.idle.rows;
      const row = Math.max(0, rows.indexOf(walking ? walker.facing8 : walker.facing4));
      const frames = Math.min(sheet.cols, walking ? anim.walk.frames : anim.idle.frames);
      const col = walking ? frameAt(walker.walkT * WALK_PLAYBACK, sheet.fps, frames, false) : frameAt(now / 1000, sheet.fps, frames, anim.idle.ping_pong);
      const uv = frameUv(col, Math.min(row, sheet.rows - 1), sheet.cols, sheet.rows);
      const c = cellOf(sheetTex, sheet.cols, sheet.rows, sheet.pad ?? 0);
      u.map.value = sheetTex;
      u.uvOffset.value = uv.offset;
      u.uvRepeat.value = uv.repeat;
      u.texel.value = c.texel;
      u.pad.value = c.pad;
      u.premult.value = sheetTex.premultiplyAlpha ? 1 : 0;
      const p = framePlane(sheet.fit, SPEC, row);
      m.position.set(p.offsetX, p.offsetY, 0);
      m.scale.set(p.width, p.height, 1);
    } else {
      u.map.value = still;
      u.uvOffset.value = [0, 0];
      u.uvRepeat.value = [1, 1];
      u.texel.value = cellOf(still).texel;
      u.pad.value = [0, 0];
      u.premult.value = 0;
      m.position.set(STILL.offsetX, STILL.offsetY, 0);
      m.scale.set(STILL.width, STILL.height, 1);
    }
    const look = walker.look(now);
    u.glitch.value = look.glitch;
    u.opacity.value = look.opacity;
    u.seed.value = look.glitch > 0 ? Math.floor(now / 40) % 97 : 0;
    u.outline.value = pulse;
    // A move or the outline easing draws every frame. Standing still, the idle sheet draws only
    // when its next frame is due, at its own frame rate; a still PNG draws nothing (03p).
    if (busy || outlineMoving) invalidate();
    else if (sheet && sheetTex && !nextIdle.current) {
      const period = 1000 / sheet.fps;
      nextIdle.current = window.setTimeout(() => {
        nextIdle.current = 0;
        invalidate();
      }, period - (now % period) + 1);
    }
  });

  return (
    <group ref={group} rotation-y={YAW}>
      <mesh ref={mesh} renderOrder={1} material={material}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

// The 3D floor shadow, under the walker. Fades out with the avatar during a glitch.
export function PlayerShadow({ walker, heightM, texture, opacity }: { walker: Walker; heightM: number; texture: CanvasTexture; opacity: number }) {
  const mesh = useRef<Mesh>(null);
  const s = heightM * AVATAR.shadow.size_of_height;
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    m.position.set(walker.pos[0], 0.003, walker.pos[1]);
    (m.material as { opacity: number }).opacity = opacity * walker.look(performance.now()).opacity;
  });
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} renderOrder={0}>
      <planeGeometry args={[s, s]} />
      <meshBasicMaterial map={texture} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// A clickable object (for now the 02b test box), made to feel like a game (03y): a slow white glow
// pulses around it (never a static outline), it sits on a soft round shadow, and while its panel
// is open it floats up about 12 cm (ease out) and settles back down when it closes, with a sound
// each way.
const FLOAT_M = 0.12;
const FLOAT_RATE = 7; // per second: how quickly it eases toward its height
const GLOW_PERIOD_S = 2.4;
export const TEST_ID = 'test-object'; // the press target id of the test box

export function ClickableBox({ tile, size, shadow, open, onRef }: { tile: Tile; size: number; shadow: CanvasTexture; open: boolean; onRef: (m: Mesh | null) => void }) {
  const [x, z] = tileCenter(...tile);
  const body = useRef<Group>(null);
  const glow = useRef<Mesh>(null);
  const shade = useRef<Mesh>(null);
  const lift = useRef(0);
  const first = useRef(true);
  const glowWave = useRef(0.5);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => watchAnimation('test box float', () => Math.abs((open ? FLOAT_M : 0) - lift.current) > 1e-3), [open]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    (open ? liftSound : dropSound)();
    wake();
    invalidate();
  }, [open, invalidate]);

  useFrame((_, delta) => {
    const target = open ? FLOAT_M : 0;
    lift.current += (target - lift.current) * (1 - Math.exp(-FLOAT_RATE * Math.min(delta, 0.1)));
    if (Math.abs(target - lift.current) < 1e-4) lift.current = target;
    const now = performance.now();
    const w = pulseStep(glowWave.current, now, GLOW_PERIOD_S, delta);
    glowWave.current = w.value;
    const pressed = pressedObject(TEST_ID, now);
    const wave = Math.max(w.value, pressed);
    if (body.current) body.current.position.y = lift.current;
    if (glow.current) {
      (glow.current.material as MeshBasicMaterial).opacity = 0.06 + 0.26 * wave + 0.25 * pressed;
      glow.current.scale.setScalar(1.08 + 0.06 * wave);
    }
    if (shade.current) {
      const k = lift.current / FLOAT_M;
      shade.current.scale.setScalar(1 - 0.25 * k);
      (shade.current.material as MeshBasicMaterial).opacity = 0.32 - 0.12 * k;
    }
    // the glow pulses while the room is awake, then rests (03p)
    if (lift.current !== target || w.moving || pressed > 0 || isAwake(now)) invalidate();
  });

  return (
    <group position={[x, 0, z]}>
      <mesh ref={shade} rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[size * 1.7, size * 1.7]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={body}>
        <mesh ref={onRef} position-y={size / 2} userData={{ clickable: true }}>
          <boxGeometry args={[size, size, size]} />
          <meshLambertMaterial color="#c49a6c" />
        </mesh>
        <mesh ref={glow} position-y={size / 2} renderOrder={2}>
          <boxGeometry args={[size, size, size]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.1} depthWrite={false} toneMapped={false} side={BackSide} />
        </mesh>
      </group>
    </group>
  );
}
