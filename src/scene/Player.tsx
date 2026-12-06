import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BackSide, BoxGeometry, CanvasTexture, EdgesGeometry, type Group, type Mesh, ShaderMaterial, SRGBColorSpace, type Texture, TextureLoader } from 'three';
import anim from '../../config/animation.json';
import { frameAt, framePlane, frameUv, type Fit } from '../../shared/sheet';
import { along, besideTile, destination, facing4, facing8, findPath, pathLength, type Facing4, type Facing8, type Grid, type Tile } from '../../shared/walk';
import { glitch as glitchSound } from '../lib/sfx';
import { AVATAR, avatarPlane, project, tileCenter, YAW } from './camera';

// The player in the room (brief 03d): where it stands, how it gets somewhere, and how it looks
// while it does. Without a walk sheet a move is a glitch (flicker out, reappear); with one the
// avatar walks the path at walk speed. Idle and walk sheets play when they exist; otherwise the
// still PNG. Same feet anchor and 3D shadow either way.

export interface Sheet {
  url: string;
  cols: number;
  rows: number;
  fps: number;
  fit: Fit;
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
const GLITCH_MS = G.out_ms + G.in_ms + G.settle_ms;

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
  points: [number, number][] = []; // the path being walked, starting where the move began
  tiles: Tile[] = []; // tile at each point after the first
  dist = 0;
  moving = false;
  facing8: Facing8 = 'down';
  facing4: Facing4 = 'down';
  walkT = 0; // seconds into the walk loop
  glitch: { t0: number; from: [number, number]; to: [number, number]; toTile: Tile; jumped: boolean } | null = null;
  arrive: (() => void) | null = null; // runs once when the move ends (open the object walked to)
  onTile: (t: Tile) => void = () => {};

  constructor(tile: Tile) {
    this.tile = tile;
    this.pos = tileCenter(...tile);
  }

  // The tile the walker is on now, or heading into: a new path starts there, so a retarget
  // mid-step never cuts a corner.
  private from(): Tile {
    if (!this.moving || !this.points.length) return this.tile;
    const { seg } = along(this.points, this.dist);
    return this.tiles[Math.min(seg, this.tiles.length - 1)] ?? this.tile;
  }

  go(grid: Grid, tapped: Tile, canWalk: boolean, then: (() => void) | null = null) {
    const start = this.from();
    const goal = destination(grid, start, tapped);
    this.send(grid, start, goal, canWalk, then);
  }

  // Walk (or glitch) to stand beside an object, then face it and run `then`.
  goBeside(grid: Grid, object: Tile, canWalk: boolean, then: () => void) {
    const start = this.from();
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
    // mid-step, the route first finishes the step into `start`
    const sameTile = start[0] === this.tile[0] && start[1] === this.tile[1];
    const route: Tile[] = this.moving && (!sameTile || !path.length) ? [start, ...path] : path;
    if (!route.length) {
      this.moving = false;
      this.finish();
      return;
    }
    if (!canWalk) {
      this.moving = false;
      this.points = [];
      this.glitch = { t0: performance.now(), from: [...this.pos], to: tileCenter(...goal), toTile: goal, jumped: false };
      glitchSound();
      return;
    }
    // points[k + 1] is the center of tiles[k]; the walk starts where the avatar is
    this.points = [[...this.pos], ...route.map((t) => tileCenter(...t))];
    this.tiles = route;
    this.dist = 0;
    this.moving = true;
  }

  private finish() {
    this.moving = false;
    const done = this.arrive;
    this.arrive = null;
    done?.();
  }

  // Advances one frame. Returns true while something is still moving.
  step(dt: number, now: number): boolean {
    if (this.glitch) {
      const g = this.glitch;
      const t = now - g.t0;
      if (!g.jumped && t >= G.out_ms) {
        g.jumped = true;
        const [dx, dy] = screenStep(g.to[0] - g.from[0], g.to[1] - g.from[1]);
        if (dx || dy) {
          this.facing8 = facing8(dx, dy);
          this.facing4 = facing4(dx, dy);
        }
        this.pos = [...g.to];
        this.setTile(g.toTile);
      }
      if (t >= GLITCH_MS) {
        this.glitch = null;
        this.finish();
      }
      return true;
    }
    if (!this.moving) return false;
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
      this.setTile(this.tiles[this.tiles.length - 1]);
      this.walkT = 0;
      this.finish();
      return true;
    }
    // the tile underfoot changes halfway along each step
    const len = Math.hypot(bx - ax, bz - az);
    if (len && Math.hypot(at[0] - ax, at[1] - az) >= len / 2) this.setTile(this.tiles[seg]);
    return true;
  }

  private setTile(t: Tile) {
    if (t[0] === this.tile[0] && t[1] === this.tile[1]) return;
    this.tile = t;
    this.onTile(t);
  }

  // 0 = clear, 1 = fully broken up; and how visible the avatar is, during a glitch move
  look(now: number): { glitch: number; opacity: number } {
    const g = this.glitch;
    if (!g) return { glitch: 0, opacity: 1 };
    const t = now - g.t0;
    const flicker = Math.random() < 0.35 ? 0.15 : 1;
    if (t < G.out_ms) {
      const p = t / G.out_ms;
      return { glitch: p, opacity: (1 - p * p) * flicker };
    }
    if (t < G.out_ms + G.in_ms) {
      const p = (t - G.out_ms) / G.in_ms;
      return { glitch: 1 - p * 0.6, opacity: p * flicker };
    }
    const p = Math.min(1, (t - G.out_ms - G.in_ms) / G.settle_ms);
    return { glitch: 0.4 * (1 - p), opacity: 1 };
  }
}

// The avatar sprite: a texture window (a sheet cell or the whole PNG) with the glitch built in:
// RGB split, scanline jitter and flicker. Discards near-clear pixels like alphaTest did.
function spriteMaterial(map: Texture) {
  return new ShaderMaterial({
    transparent: true,
    toneMapped: false,
    uniforms: {
      map: { value: map },
      uvOffset: { value: [0, 0] },
      uvRepeat: { value: [1, 1] },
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
      uniform float glitch;
      uniform float seed;
      uniform float opacity;
      varying vec2 vUv;
      float rnd(float x) { return fract(sin(x * 91.31 + seed * 17.13) * 43758.5453); }
      vec4 cell(vec2 uv) {
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
        return texture2D(map, uvOffset + uv * uvRepeat);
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
        a *= opacity * scan;
        if (a < 0.01) discard;
        vec3 col = mix(c.rgb, vec3(r.r, c.g, b.b), glitch);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }
    `,
  });
}

function useSheetTexture(url: string) {
  const t = useLoader(TextureLoader, url);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const STILL = avatarPlane();

// The avatar: the still PNG, or the idle / walk sheet when there is one. Feet on the walker.
export function PlayerSprite({ url, sheets, walker }: { url: string; sheets: Sheets; walker: Walker }) {
  const still = useSheetTexture(url);
  const idleTex = useSheetTexture(sheets.idle?.url ?? url);
  const walkTex = useSheetTexture(sheets.walk?.url ?? url);
  const material = useMemo(() => spriteMaterial(still), [still]);
  useEffect(() => () => material.dispose(), [material]);
  const group = useRef<Group>(null);
  const mesh = useRef<Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);

  useFrame((_, delta) => {
    const now = performance.now();
    const busy = walker.step(Math.min(delta, 1 / 20), now);
    const g = group.current;
    const m = mesh.current;
    if (!g || !m) return;
    g.position.set(walker.pos[0], 0, walker.pos[1]);

    const walking = walker.moving && !!sheets.walk;
    const sheet = walking ? sheets.walk : sheets.idle;
    const u = material.uniforms;
    if (sheet) {
      const rows = walking ? anim.walk.rows : anim.idle.rows;
      const row = Math.max(0, rows.indexOf(walking ? walker.facing8 : walker.facing4));
      const frames = Math.min(sheet.cols, walking ? anim.walk.frames : anim.idle.frames);
      const col = walking ? frameAt(walker.walkT, sheet.fps, frames, false) : frameAt(now / 1000, sheet.fps, frames, anim.idle.ping_pong);
      const uv = frameUv(col, Math.min(row, sheet.rows - 1), sheet.cols, sheet.rows);
      u.map.value = walking ? walkTex : idleTex;
      u.uvOffset.value = uv.offset;
      u.uvRepeat.value = uv.repeat;
      const p = framePlane(sheet.fit, SPEC, row);
      m.position.set(p.offsetX, p.offsetY, 0);
      m.scale.set(p.width, p.height, 1);
    } else {
      u.map.value = still;
      u.uvOffset.value = [0, 0];
      u.uvRepeat.value = [1, 1];
      m.position.set(STILL.offsetX, STILL.offsetY, 0);
      m.scale.set(STILL.width, STILL.height, 1);
    }
    const look = walker.look(now);
    u.glitch.value = look.glitch;
    u.opacity.value = look.opacity;
    u.seed.value = look.glitch > 0 ? Math.floor(now / 40) % 97 : 0;
    // sheets animate all the time; a still avatar only redraws while it moves
    if (busy || sheet) invalidate();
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

// A clickable object (for now the 02b test box): a white outline and a soft halo.
export function ClickableBox({ tile, size, shadow, onRef }: { tile: Tile; size: number; shadow: CanvasTexture; onRef: (m: Mesh | null) => void }) {
  const [x, z] = tileCenter(...tile);
  const edges = useMemo(() => new EdgesGeometry(new BoxGeometry(size * 1.04, size * 1.04, size * 1.04)), [size]);
  return (
    <group position={[x, 0, z]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[size * 1.7, size * 1.7]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={onRef} position-y={size / 2} userData={{ clickable: true }}>
        <boxGeometry args={[size, size, size]} />
        <meshLambertMaterial color="#c49a6c" />
      </mesh>
      <lineSegments geometry={edges} position-y={size / 2} renderOrder={2}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.9} />
      </lineSegments>
      <mesh position-y={size / 2} renderOrder={2}>
        <boxGeometry args={[size * 1.14, size * 1.14, size * 1.14]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} depthWrite={false} toneMapped={false} side={BackSide} />
      </mesh>
    </group>
  );
}
