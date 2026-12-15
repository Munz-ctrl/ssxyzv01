import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BackSide, type CanvasTexture, type Group, LinearFilter, type Mesh, MeshBasicMaterial, ShaderMaterial, SRGBColorSpace, type Texture, TextureLoader } from 'three';
import objectsConfig from '../../config/objects.json';
import { cardSize, fits, footprintCenter, footprintTiles, turnedSize, type Size3 } from '../../shared/objects';
import type { Edge } from '../../shared/room';
import { tileKey, type Tile } from '../../shared/walk';
import type { PlacedObject } from '../lib/data';
import { watchAnimation } from '../lib/perf';
import { drop as dropSound, lift as liftSound, thud } from '../lib/sfx';
import { pressedObject, pulseStep, wake } from './activity';
import { ROOM, tileCenter, TILT, YAW } from './camera';

// Objects in the room (brief 03f). Each one is a camera-facing card: the cutout picture on a
// vertical plane, sized so it stands as tall as the real thing and its top shows as the camera
// sees it, on a soft round shadow at the middle of its footprint. Real objects (a photo of
// something the player has) get a thin white sticker edge; imagined ones are slightly ghosted.
// A slow white glow pulses around every one (clickable, like the 03y test box) and it floats up
// while its panel is open. Reward boxes are cardboard cubes that drop in and open on a tap.

const R = objectsConfig.render;
const BOX = objectsConfig.box.size_m;
const DEFAULT_SIZE: Size3 = [0.5, 0.5, 0.5];
const PAD = 0.08; // the plane is this much bigger than the picture on each side: room for the edge and glow
const FLOAT_RATE = 7; // per second: how quickly a card eases toward its height
const GLOW_PERIOD_S = 2.4;
const GLOW_PX = 7;
const POP_S = 0.45;
const BOX_DROP = 3;
const GRAVITY = 9.8;

export type Drawn = PlacedObject & { tile: Tile };
export type Pickable = { id: string; kind: 'card' | 'box'; tile: Tile; tiles: Tile[]; flip?: boolean; texture?: Texture };

const toWorld = ([gx, gz]: [number, number]): [number, number] => [gx - ROOM.width / 2, gz - ROOM.depth / 2];

// The tiles a placement covers. A box still waiting for its object holds one tile; the server
// counts the same.
export function tilesOf(p: PlacedObject): Tile[] {
  if (!p.tile) return [];
  return footprintTiles(p.tile, p.object?.size ?? DEFAULT_SIZE, p.rotation);
}

// Where an object that has no tile yet (a reward that just opened, something back out of my
// stuff) is set down: the nearest tile to the avatar that fits it, never the avatar's own tile or
// one off screen. Null when nothing fits.
export function dropTile(p: PlacedObject, near: Tile, width: number, depth: number, taken: Set<string>, walls: Edge[]): Tile | null {
  const size = p.state === 'boxed' || !p.object ? DEFAULT_SIZE : p.object.size;
  const cands: Tile[] = [];
  for (let i = 0; i < width; i++) for (let j = 0; j < depth; j++) cands.push([i, j]);
  cands.sort((a, b) => Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]));
  const blocked = new Set([...taken, tileKey(near)]);
  return cands.find((t) => fits(footprintTiles(t, size, p.rotation), width, depth, blocked, walls)) ?? null;
}

// Signed urls change on every list; the picture behind them does not. Keep the first one per
// object so the card never reloads its texture.
const firstUrl = new Map<string, string>();
const stableUrl = (o: NonNullable<PlacedObject['object']>) => {
  if (!firstUrl.has(o.id)) firstUrl.set(o.id, o.url);
  return firstUrl.get(o.id)!;
};

// A small alpha copy of each picture, so a tap on the clear corners of a card falls through to
// whatever is behind it.
const masks = new WeakMap<Texture, { w: number; h: number; a: Uint8ClampedArray } | null>();
export function opaqueAt(t: Texture | undefined, u: number, v: number): boolean {
  if (!t) return true;
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  let m = masks.get(t);
  if (m === undefined) {
    try {
      const img = t.image as CanvasImageSource;
      const c = document.createElement('canvas');
      c.width = c.height = 48;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0, 48, 48);
      const data = g.getImageData(0, 0, 48, 48).data;
      const a = new Uint8ClampedArray(48 * 48);
      for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3];
      m = { w: 48, h: 48, a };
    } catch {
      m = null; // unreadable: the whole card counts
    }
    masks.set(t, m);
  }
  if (!m) return true;
  const x = Math.round(u * (m.w - 1));
  const y = Math.round((1 - v) * (m.h - 1));
  // a cell of slack around the figure, so thin things still take a tap
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && m.a[yy * m.w + xx] > 30) return true;
    }
  }
  return false;
}

// Plane uv -> picture uv (the plane is padded, and a quarter turn mirrors the card).
export function pictureUv(u: number, v: number, flip: boolean): [number, number] {
  const p = PAD / (1 + 2 * PAD);
  const pu = (u - p) / (1 - 2 * p);
  return [flip ? 1 - pu : pu, (v - p) / (1 - 2 * p)];
}

function cardMaterial(map: Texture) {
  return new ShaderMaterial({
    transparent: true,
    toneMapped: false,
    uniforms: {
      map: { value: map },
      pad: { value: PAD / (1 + 2 * PAD) },
      flip: { value: 0 },
      edge: { value: [0.01, 0.01] }, // the sticker edge, in picture uv
      sticker: { value: 0 },
      glow: { value: 0 },
      opacity: { value: 1 },
      saturation: { value: 1 },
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
      uniform float pad;
      uniform float flip;
      uniform vec2 edge;
      uniform float sticker;
      uniform float glow;
      uniform float opacity;
      uniform float saturation;
      varying vec2 vUv;
      float alphaAt(vec2 uv) {
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
        return texture2D(map, uv).a;
      }
      void main() {
        vec2 uv = (vUv - pad) / (1.0 - 2.0 * pad);
        if (flip > 0.5) uv.x = 1.0 - uv.x;
        vec4 c = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec4(0.0) : texture2D(map, uv);
        float a = c.a;
        float grey = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        vec3 col = mix(vec3(grey), c.rgb, saturation);
        // the sticker: a thin solid white edge around the cutout
        float ring = 0.0;
        if (sticker > 0.5) {
          for (int i = 0; i < 16; i++) {
            float t = float(i) * 0.3927;
            vec2 o = vec2(cos(t), sin(t)) * edge;
            ring = max(ring, max(alphaAt(uv + o), alphaAt(uv + o * 0.5)));
          }
          ring = smoothstep(0.2, 0.6, ring) * (1.0 - smoothstep(0.05, 0.5, a));
        }
        col = mix(col, vec3(1.0), ring / max(ring + a, 1e-4));
        float body = max(a, ring);
        // the clickable glow: a faint soft gradient (an average, not an edge), pulsing; it must
        // never read as the sticker
        float halo = 0.0;
        if (glow > 0.001) {
          vec2 far = edge * ${(GLOW_PX / R.sticker_px).toFixed(3)};
          float sum = 0.0;
          for (int i = 0; i < 12; i++) {
            float t = float(i) * 0.5236;
            vec2 o = vec2(cos(t), sin(t)) * far;
            sum += alphaAt(uv + o) + alphaAt(uv + o * 0.55);
          }
          halo = (sum / 24.0) * (1.0 - smoothstep(0.05, 0.5, body)) * glow;
        }
        col = mix(col, vec3(1.0), halo / max(halo + body, 1e-4));
        float alpha = max(body * opacity, halo);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

function usePicture(url: string) {
  const t = useLoader(TextureLoader, url);
  if (t.colorSpace !== SRGBColorSpace) {
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  }
  return t;
}

const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

export function ObjectCard({
  item,
  open,
  pop,
  shadow,
  onRef,
}: {
  item: Drawn;
  open: boolean;
  pop: boolean; // it just came out of a box
  shadow: CanvasTexture;
  onRef: (p: Pickable, mesh: Mesh | null) => void;
}) {
  const o = item.object!;
  const map = usePicture(stableUrl(o));
  const material = useMemo(() => cardMaterial(map), [map]);
  useEffect(() => () => material.dispose(), [material]);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const body = useRef<Group>(null);
  const shade = useRef<Mesh>(null);
  const lift = useRef(0);
  const born = useRef(pop ? performance.now() : 0);
  const first = useRef(true);
  const glowWave = useRef(0.5);

  const flip = item.rotation === 90 || item.rotation === 270;
  const [cx, cz] = toWorld(footprintCenter(item.tile, o.size, item.rotation));
  const { width, height } = cardSize(o.size, item.rotation, o.aspect || 1, TILT);
  const [w, d] = turnedSize(o.size, item.rotation);
  // the picture's bottom edge is the corner nearest the camera: sink the plane so it lands there
  const sink = ((w + d) / (2 * Math.SQRT2)) * Math.tan(TILT);
  const shadowSize = Math.max(w, d) * 1.4 + 0.2;
  const real = item.reality === 'real';

  useEffect(() => {
    wake(); // a new object glows for a while
    if (first.current) {
      first.current = false;
      invalidate();
      return;
    }
    (open ? liftSound : dropSound)();
    invalidate();
  }, [open, invalidate]);
  useEffect(() => watchAnimation('object float', () => Math.abs((open ? R.float_m : 0) - lift.current) > 1e-3 || born.current > 0), [open]);

  useFrame((_, delta) => {
    const target = open ? R.float_m : 0;
    lift.current += (target - lift.current) * (1 - Math.exp(-FLOAT_RATE * Math.min(delta, 0.1)));
    if (Math.abs(target - lift.current) < 1e-4) lift.current = target;
    const now = performance.now();
    const w = pulseStep(glowWave.current, now, GLOW_PERIOD_S, delta);
    glowWave.current = w.value;
    const pressed = pressedObject(item.id, now);
    const popping = born.current > 0;
    const grow = born.current ? Math.min(1, (now - born.current) / (POP_S * 1000)) : 1;
    const s = born.current ? Math.max(0.05, easeOutBack(grow)) : 1;
    if (grow >= 1) born.current = 0;
    if (body.current) {
      body.current.position.y = lift.current;
      body.current.scale.setScalar(s);
    }
    if (shade.current) {
      const k = lift.current / R.float_m;
      shade.current.scale.setScalar((1 - 0.25 * k) * Math.min(1, s));
      (shade.current.material as MeshBasicMaterial).opacity = 0.32 - 0.12 * k;
    }
    // the edge stays sticker_px wide on screen at any zoom (camera.zoom = screen px per meter)
    const pxH = height * Math.cos(TILT) * camera.zoom;
    const pxW = width * camera.zoom;
    const u = material.uniforms;
    u.edge.value = [R.sticker_px / Math.max(pxW, 1), R.sticker_px / Math.max(pxH, 1)];
    u.flip.value = flip ? 1 : 0;
    u.sticker.value = real ? 1 : 0;
    u.opacity.value = real ? 1 : R.imagined_opacity;
    u.saturation.value = real ? 1 : R.imagined_saturation;
    u.glow.value = 0.1 + 0.3 * w.value + 0.45 * pressed; // a press lights it up at once (03p)
    // the glow pulses while the room is awake, then rests (03p)
    if (lift.current !== target || popping || w.moving || pressed > 0) invalidate();
  });

  return (
    <group position={[cx, 0, cz]}>
      <mesh ref={shade} rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[shadowSize, shadowSize]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={body}>
        <group rotation-y={YAW}>
          <mesh
            ref={(m) => onRef({ id: item.id, kind: 'card', tile: item.tile, tiles: tilesOf(item), flip, texture: map }, m)}
            position-y={height / 2 - sink}
            scale={[width * (1 + 2 * PAD), height * (1 + 2 * PAD), 1]}
            renderOrder={1}
            material={material}
          >
            <planeGeometry args={[1, 1]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

// A reward box: a 0.5 m cardboard cube on its tile, pulsing with the clickable glow. A box that
// just dropped falls in, bounces and thuds.
export function RewardBox({ item, fresh, shadow, onRef }: { item: Drawn; fresh: boolean; shadow: CanvasTexture; onRef: (p: Pickable, mesh: Mesh | null) => void }) {
  const [x, z] = tileCenter(...item.tile);
  const mesh = useRef<Mesh>(null);
  const glow = useRef<Mesh>(null);
  const shade = useRef<Mesh>(null);
  const rest = BOX / 2;
  const fall = useRef({ y: fresh ? BOX_DROP + rest : rest, v: 0, bounces: 0, done: !fresh });
  const glowWave = useRef(0.5);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    wake();
    invalidate();
    return watchAnimation('box fall', () => !fall.current.done);
  }, [invalidate]);

  useFrame((_, delta) => {
    const b = fall.current;
    if (!b.done) {
      const dt = Math.min(delta, 1 / 30);
      b.v -= GRAVITY * dt;
      b.y += b.v * dt;
      if (b.y <= rest) {
        b.y = rest;
        if (b.bounces === 0) thud();
        if (b.bounces < 2 && Math.abs(b.v) > 1) {
          b.v = -b.v * 0.3;
          b.bounces += 1;
        } else {
          b.v = 0;
          b.done = true;
        }
      }
    }
    const now = performance.now();
    const w = pulseStep(glowWave.current, now, GLOW_PERIOD_S, delta);
    glowWave.current = w.value;
    const pressed = pressedObject(item.id, now);
    const wave = Math.max(w.value, pressed);
    if (mesh.current) mesh.current.position.y = b.y;
    if (glow.current) {
      glow.current.position.y = b.y;
      (glow.current.material as MeshBasicMaterial).opacity = 0.06 + 0.26 * wave + 0.25 * pressed;
      glow.current.scale.setScalar(1.08 + 0.06 * wave);
    }
    if (shade.current) {
      const up = (b.y - rest) / BOX_DROP;
      shade.current.scale.setScalar(1 + up * 0.6);
      (shade.current.material as MeshBasicMaterial).opacity = 0.32 * (1 - up * 0.7);
    }
    if (!b.done || w.moving || pressed > 0) invalidate();
  });

  return (
    <group position={[x, 0, z]}>
      <mesh ref={shade} rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[BOX * 1.7, BOX * 1.7]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={(m) => ((mesh.current = m), onRef({ id: item.id, kind: 'box', tile: item.tile, tiles: [item.tile] }, m))} position-y={fall.current.y}>
        <boxGeometry args={[BOX, BOX, BOX]} />
        <meshLambertMaterial color="#c49a6c" />
      </mesh>
      <mesh ref={glow} position-y={fall.current.y} renderOrder={2}>
        <boxGeometry args={[BOX, BOX, BOX]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.1} depthWrite={false} toneMapped={false} side={BackSide} />
      </mesh>
    </group>
  );
}

// A starter drawn by the room instead of a picture (03y3): the test box (`box`, the 02b cardboard
// cube) and the glowy hue (`hue`, a soft light orb hovering at chest height). Same behaviour as a
// card: the pulsing glow, the press flash, floating while its panel is open.
const HUE_RADIUS = 0.13;
const HUE_HOVER_M = 0.85;
const HUE_BOB_M = 0.04;

export function DrawnObject({ item, open, shadow, onRef }: { item: Drawn; open: boolean; shadow: CanvasTexture; onRef: (p: Pickable, mesh: Mesh | null) => void }) {
  const o = item.object!;
  const hue = o.look === 'hue';
  const [cx, cz] = toWorld(footprintCenter(item.tile, o.size, item.rotation));
  const [w, d, h] = turnedSize(o.size, item.rotation);
  const body = useRef<Group>(null);
  const glow = useRef<Mesh>(null);
  const core = useRef<Mesh>(null);
  const shade = useRef<Mesh>(null);
  const lift = useRef(0);
  const first = useRef(true);
  const glowWave = useRef(0.5);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    wake();
    if (first.current) {
      first.current = false;
      invalidate();
      return;
    }
    (open ? liftSound : dropSound)();
    invalidate();
  }, [open, invalidate]);
  useEffect(() => watchAnimation('drawn object float', () => Math.abs((open ? R.float_m : 0) - lift.current) > 1e-3), [open]);

  useFrame((_, delta) => {
    const target = open ? R.float_m : 0;
    lift.current += (target - lift.current) * (1 - Math.exp(-FLOAT_RATE * Math.min(delta, 0.1)));
    if (Math.abs(target - lift.current) < 1e-4) lift.current = target;
    const now = performance.now();
    const wv = pulseStep(glowWave.current, now, GLOW_PERIOD_S, delta);
    glowWave.current = wv.value;
    const pressed = pressedObject(item.id, now);
    const wave = Math.max(wv.value, pressed);
    // the hue bobs with the same wave, so it rests when the room rests (03p)
    const bob = hue ? (wv.value - 0.5) * 2 * HUE_BOB_M : 0;
    if (body.current) body.current.position.y = lift.current + bob;
    if (glow.current) {
      const m = glow.current.material as MeshBasicMaterial;
      m.opacity = hue ? 0.18 + 0.22 * wave + 0.25 * pressed : 0.06 + 0.26 * wave + 0.25 * pressed;
      glow.current.scale.setScalar(hue ? 1 + 0.18 * wave : 1.08 + 0.06 * wave);
    }
    if (core.current && hue) (core.current.material as MeshBasicMaterial).opacity = 0.75 + 0.25 * wave;
    if (shade.current) {
      const k = lift.current / R.float_m;
      shade.current.scale.setScalar(1 - 0.25 * k);
      (shade.current.material as MeshBasicMaterial).opacity = (hue ? 0.14 : 0.32) - 0.08 * k;
    }
    if (lift.current !== target || wv.moving || pressed > 0) invalidate();
  });

  const pick = (m: Mesh | null) => onRef({ id: item.id, kind: 'card', tile: item.tile, tiles: tilesOf(item) }, m);
  const shadowSize = hue ? 0.55 : Math.max(w, d) * 1.7;
  const color = o.color ?? '#ffd9a8';

  return (
    <group position={[cx, 0, cz]}>
      <mesh ref={shade} rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[shadowSize, shadowSize]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={body}>
        {hue ? (
          <group position-y={HUE_HOVER_M}>
            {/* the tap target: the whole glow, invisible */}
            <mesh ref={pick} visible={false}>
              <sphereGeometry args={[HUE_RADIUS * 2.2, 12, 8]} />
              <meshBasicMaterial />
            </mesh>
            <mesh ref={core} renderOrder={2}>
              <sphereGeometry args={[HUE_RADIUS, 24, 16]} />
              <meshBasicMaterial color="#fff6e8" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh ref={glow} renderOrder={3}>
              <sphereGeometry args={[HUE_RADIUS * 2, 24, 16]} />
              <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} toneMapped={false} blending={AdditiveBlending} />
            </mesh>
          </group>
        ) : (
          <>
            <mesh ref={pick} position-y={h / 2}>
              <boxGeometry args={[w, h, d]} />
              <meshLambertMaterial color="#c49a6c" />
            </mesh>
            <mesh ref={glow} position-y={h / 2} renderOrder={2}>
              <boxGeometry args={[w, h, d]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.1} depthWrite={false} toneMapped={false} side={BackSide} />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
}
