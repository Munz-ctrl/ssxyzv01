import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  BoxGeometry,
  CanvasTexture,
  EdgesGeometry,
  type Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import anim from '../../config/animation.json';
import { defaultRoom, type Edge, type Room, type WallRun } from '../../shared/room';
import { makeGrid, tileKey, type Grid, type Tile } from '../../shared/walk';
import type { PlacedObject } from '../lib/data';
import { holdDone, holdStart, tap as tapSound, thud } from '../lib/sfx';
import {
  AVATAR,
  cameraDirection,
  clampView,
  FLOOR,
  MOVES,
  offscreenTiles,
  panLimit,
  pickOnFloor,
  project,
  PROXY,
  pxPerMeter,
  ROOM,
  ROOM_RULES,
  rubber,
  type ScenePick,
  tileCenter,
  YAW,
} from './camera';

export type { ScenePick };
import { EXPOSURE, getSun, setSun, type Sun, SUN_DEFAULT, subscribeSun, sunDirection } from './light';
import { setLook, surfaceMaterial } from './surfaceMaterial';
import { ClickableBox, PlayerShadow, PlayerSprite, type Sheets, Walker } from './Player';
import { useTexture, Walls } from './Walls';
import { type Drawn, dropTile, ObjectCard, opaqueAt, type Pickable, pictureUv, RewardBox, tilesOf } from './Objects';

// New players stand in the room as the placeholder until they make their own avatar.
const PRESETS_DIR = '/avatars/';
const PLACEHOLDER = `${PRESETS_DIR}avatar_00_placeholdermaniquin.png`;
const PLACEHOLDER_HEIGHT_M = 1.8;
const PLAYER_TILE = anim.start_tile as Tile;
const TEST_OBJECT = anim.test_object as unknown as { name: string; tile: Tile; size_m: number } | null;
const BUBBLE_GAP_M = 0.15;
const CAMERA_DISTANCE = 50;
const FLOOR_SIZE = 200;
const EDIT_GRID = 1; // grid line opacity in edit mode
const TAP_PX = 8;
const TAP_MS = 450;
const LINE_PICK_PX = 14;
const AVATAR_TAP = anim.avatar_tap;
const FOLLOW = anim.follow;
const OBJECT_REACH_TILES = 2;

const BOX_SIZE = 0.5;
const BOX_DROP = 3;
const GRAVITY = 9.8;

const viewportKey = () => `${window.innerWidth}x${window.innerHeight}`;
const subscribeViewport = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};

const debugCam = () => new URLSearchParams(window.location.search).get('debug') === 'cam';

interface Measure {
  k: number;
  angle: number;
  personPx: number;
}

interface DroppedBox {
  id: number;
  tile: [number, number];
}

interface SceneProps {
  room: boolean; // signed in: walls, player and camera moves; without it only the floor shows
  layout?: Room; // walls and surfaces; the default backdrops when missing
  textures?: Record<string, string>; // texture ref -> url
  editing?: boolean;
  grid?: boolean;
  selected?: Edge | 'floor' | null;
  onPick?: (pick: ScenePick) => void; // edit mode taps (floor, line, wall)
  avatarUrl?: string; // the player's own avatar; the placeholder when missing
  avatarHeight?: number; // meters
  working?: boolean; // an avatar is being made
  onHoldEdit?: () => void; // a 3 s hold on the room enters edit mode; missing = holds do nothing
  sheets?: Sheets; // idle / walk sprite sheets for the avatar (03d); none = the still PNG and the glitch move
  onOpen?: (name: string) => void; // the avatar reached a clickable object it was sent to
  opened?: string | null; // the object whose panel is open: it floats (03y)
  onAvatar?: (open: boolean) => void; // the avatar was tapped: zoomed in (open My Avatar) or back out (03d2)
  avatarOpen?: boolean; // My Avatar is open; when it closes the camera eases back out
  onCloseObject?: () => void; // the avatar walked away from the open object
  // objects (03f)
  objects?: PlacedObject[]; // undefined until loaded
  openObject?: string | null; // the room object whose panel is open: it floats
  onObject?: (id: string) => void; // the avatar reached an object it was sent to
  onBox?: (id: string) => void; // the avatar reached a reward box
  onDropObject?: (id: string, tile: Tile) => void; // an object without a tile was set down here
  placing?: boolean; // move mode: the next floor tap goes to onPlaceAt instead of walking
  onPlaceAt?: (tile: Tile) => void;
}

interface HoldRing {
  key: number;
  x: number; // client px
  y: number;
}

// Zoom and pan shared by the camera rig and the gesture handler. Only these ever move.
class View {
  zoom = 1;
  pan: [number, number] = [0, 0];
  focused = false;
  follow = true; // the camera may follow the walking avatar; a manual pan or pinch pauses it until the next walk (03y2)
  tween: { from: [number, number, number]; to: [number, number, number]; t0: number; dur: number } | null = null;

  moveTo(zoom: number, pan: [number, number], halfW: number, halfH: number, dur = MOVES.ease_seconds) {
    const c = clampView(zoom, pan, halfW, halfH);
    this.tween = { from: [this.zoom, ...this.pan], to: [c.zoom, ...c.pan], t0: performance.now(), dur: dur * 1000 };
  }
}

export default function Scene({
  room,
  layout,
  textures = {},
  editing = false,
  grid = true,
  selected = null,
  onPick,
  avatarUrl,
  avatarHeight,
  working = false,
  onHoldEdit,
  sheets = {},
  onOpen,
  opened = null,
  onCloseObject,
  onAvatar,
  avatarOpen = false,
  objects,
  openObject = null,
  onObject,
  onBox,
  onDropObject,
  placing = false,
  onPlaceAt,
}: SceneProps) {
  const [ring, setRing] = useState<HoldRing | null>(null);
  const [debug] = useState(debugCam);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const [boxes, setBoxes] = useState<DroppedBox[]>([]);
  const nextId = useRef(1);
  const view = useRef(new View());
  const bubble = useRef<HTMLDivElement>(null);
  const walls = useRef<Group>(null);
  const roomData = useMemo(() => layout ?? defaultRoom(ROOM_RULES), [layout]);
  const walker = useRef(new Walker(PLAYER_TILE)).current;
  const closeObject = useRef(onCloseObject);
  closeObject.current = onCloseObject;
  const [playerTile, setPlayerTile] = useState<Tile>(PLAYER_TILE);
  walker.onTile = setPlayerTile;
  const testBox = useRef<Mesh | null>(null);

  // ?debug=cam: cycle through the preset avatars
  const [presets, setPresets] = useState<string[]>([]);
  const [preset, setPreset] = useState(-1);
  useEffect(() => {
    if (!debug) return;
    fetch(`${PRESETS_DIR}avatars.json`)
      .then((r) => r.json())
      .then((j: { avatars: { file: string }[] }) => setPresets(j.avatars.map((a) => a.file)))
      .catch(() => {});
  }, [debug]);

  const usingPreset = preset >= 0 && preset < presets.length;
  const url = usingPreset ? PRESETS_DIR + presets[preset] : (avatarUrl ?? PLACEHOLDER);
  const headM = usingPreset || !avatarUrl ? PLACEHOLDER_HEIGHT_M : (avatarHeight ?? PLACEHOLDER_HEIGHT_M);
  // preset PNGs carry a hand-made shadow; generated avatars get the 3D one
  const bakedShadow = url.startsWith(PRESETS_DIR);
  const player = tileCenter(...playerTile); // walls cut away by the tile the avatar stands on

  // objects with a tile: placed ones with their picture, and boxes (03f)
  const drawn = (objects ?? []).filter((o): o is Drawn => !!o.tile && (o.state === 'boxed' || (o.state === 'placed' && !!o.object)));
  const objectTiles = drawn.flatMap(tilesOf);
  const pickables = useRef(new Map<string, { pick: Pickable; mesh: Mesh }>()).current;
  const registerPick = useRef((p: Pickable, mesh: Mesh | null) => {
    if (mesh) pickables.set(p.id, { pick: p, mesh });
    else pickables.delete(p.id);
  }).current;
  // a box that turns up after the first load falls in; a box that opens leaves its object popping out
  const knownBoxes = useRef<Set<string> | null>(null);
  const wasBoxed = useRef(new Set<string>());
  const boxIds = drawn.filter((o) => o.state === 'boxed').map((o) => o.id);
  if (objects && !knownBoxes.current) knownBoxes.current = new Set(boxIds);
  useEffect(() => {
    if (!objects) return;
    for (const id of boxIds) knownBoxes.current?.add(id);
    wasBoxed.current = new Set(boxIds);
  }, [objects]); // eslint-disable-line react-hooks/exhaustive-deps

  const items: Tile[] = [...(TEST_OBJECT ? [TEST_OBJECT.tile] : []), ...boxes.map((b) => b.tile), ...objectTiles];
  const viewport = useSyncExternalStore(subscribeViewport, viewportKey);
  const walkGrid: Grid = useMemo(() => {
    const [w, h] = viewport.split('x').map(Number);
    return makeGrid(ROOM.width, ROOM.depth, roomData.walls.map((wall) => wall.edge), [...items, ...offscreenTiles(w, h)]);
  }, [roomData, viewport, items.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const taken = new Set([playerTile, ...items].map((t) => t.join(',')));
  const free: [number, number][] = [];
  for (let i = 0; i < ROOM.width; i++) {
    for (let j = 0; j < ROOM.depth; j++) if (!taken.has(`${i},${j}`)) free.push([i, j]);
  }

  // Objects with no tile yet (a reward box that just dropped, an object out of my stuff or just
  // made): set each down near the avatar, once, and tell the server where.
  const asked = useRef(new Set<string>());
  const dropTo = useRef(onDropObject);
  dropTo.current = onDropObject;
  useEffect(() => {
    if (!objects || !room) return;
    const takenNow = new Set(items.map(tileKey));
    const [w, h] = viewport.split('x').map(Number);
    for (const t of offscreenTiles(w, h)) takenNow.add(tileKey(t));
    for (const o of objects) {
      if (o.tile || o.state === 'stored') {
        asked.current.delete(o.id); // set down (or put away): it may come back out later
        continue;
      }
      if (asked.current.has(o.id)) continue;
      if (o.state === 'placed' && !o.object) continue; // nothing to draw yet
      const tile = dropTile(o, walker.tile, ROOM.width, ROOM.depth, takenNow, roomData.walls.map((wall) => wall.edge));
      if (!tile) continue;
      asked.current.add(o.id);
      for (const t of tilesOf({ ...o, tile })) takenNow.add(tileKey(t));
      dropTo.current?.(o.id, tile);
    }
  }, [objects, room, viewport, roomData]); // eslint-disable-line react-hooks/exhaustive-deps

  // an open object's panel closes once the avatar is more than 2 tiles from its footprint (03f)
  useEffect(() => {
    if (!openObject) return;
    const o = drawn.find((d) => d.id === openObject);
    if (!o) return;
    const near = Math.min(...tilesOf(o).map(([i, j]) => Math.max(Math.abs(playerTile[0] - i), Math.abs(playerTile[1] - j))));
    if (near > OBJECT_REACH_TILES) closeObject.current?.();
  }, [openObject, playerTile]); // eslint-disable-line react-hooks/exhaustive-deps

  function dropBox() {
    if (!free.length) return;
    const tile = free[Math.floor(Math.random() * free.length)];
    setBoxes((b) => [...b, { id: nextId.current++, tile }]);
  }

  // an open object's panel closes once the avatar is more than 2 tiles away from it (03y)
  useEffect(() => {
    if (!opened || !TEST_OBJECT || opened !== TEST_OBJECT.name) return;
    const [i, j] = TEST_OBJECT.tile;
    if (Math.max(Math.abs(playerTile[0] - i), Math.abs(playerTile[1] - j)) > OBJECT_REACH_TILES) closeObject.current?.();
  }, [opened, playerTile]);

  const gridOpacity = !grid ? 0 : editing ? EDIT_GRID : FLOOR.grid_opacity;
  const selectedEdge = selected && selected !== 'floor' ? selected : null;

  return (
    <>
      <div className={`scene ${room ? 'live' : ''}`} aria-hidden="true">
        <Canvas orthographic flat frameloop="demand" dpr={[1, 2]} camera={{ near: 0.1, far: 400 }} gl={{ antialias: true }}>
          <Rig view={view.current} onMeasure={debug ? setMeasure : undefined} bubble={bubble} walker={walker} headM={headM} follow={room} avatarOpen={avatarOpen} />
          {room && (
            <Gestures
              view={view.current}
              walls={walls}
              walker={walker}
              walkGrid={walkGrid}
              canWalk={!!sheets.walk}
              testBox={testBox}
              onOpen={(name) => onOpen?.(name)}
              onAvatar={(open) => onAvatar?.(open)}
              pickables={pickables}
              onObject={(id) => onObject?.(id)}
              onBox={(id) => onBox?.(id)}
              placing={placing}
              onPlaceAt={(t) => onPlaceAt?.(t)}
              headM={headM}
              editing={editing}
              onPick={(p) => onPick?.(p)}
              onHold={editing ? undefined : onHoldEdit}
              onRing={setRing}
            />
          )}
          <SunLights />
          <Floor grid={gridOpacity} url={roomData.floor_texture ? textures[roomData.floor_texture] : undefined} />
          {room && (
            <>
              <Walls room={roomData} textures={textures} player={player} grid={gridOpacity} selected={selectedEdge} groupRef={walls} />
              {!bakedShadow && <PlayerShadow walker={walker} heightM={headM} texture={softShadow()} opacity={AVATAR.shadow.opacity} />}
              <Suspense fallback={null}>
                <PlayerSprite key={url} url={url} sheets={usingPreset ? {} : sheets} walker={walker} />
              </Suspense>
              {TEST_OBJECT && <ClickableBox tile={TEST_OBJECT.tile} size={TEST_OBJECT.size_m} shadow={softShadow()} open={opened === TEST_OBJECT.name} onRef={(m) => (testBox.current = m)} />}
              {boxes.map((b) => (
                <DropBox key={b.id} tile={b.tile} />
              ))}
              {drawn.map((o) =>
                o.state === 'boxed' ? (
                  <RewardBox key={`box-${o.id}`} item={o} fresh={!knownBoxes.current?.has(o.id)} shadow={softShadow()} onRef={registerPick} />
                ) : (
                  <Suspense key={`obj-${o.id}`} fallback={null}>
                    <ObjectCard item={o} open={openObject === o.id} pop={wasBoxed.current.has(o.id)} shadow={softShadow()} onRef={registerPick} />
                  </Suspense>
                ),
              )}
              {debug && <DebugShapes />}
            </>
          )}
        </Canvas>
      </div>
      {ring && (
        <svg key={ring.key} className="hold-ring" style={{ left: ring.x, top: ring.y, animationDuration: `${MOVES.edit_hold_seconds}s` }} viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="20" pathLength={100} style={{ animationDuration: `${MOVES.edit_hold_seconds}s` }} />
        </svg>
      )}
      {room && working && (
        <div ref={bubble} className="bubble" aria-label="making your avatar">
          <span>.</span>
          <span>.</span>
          <span>.</span>
        </div>
      )}
      {debug && (
        <div className="debug-cam">
          {measure && (
            <>
              <div>k {measure.k.toFixed(1)} px/m</div>
              <div>floor line {measure.angle.toFixed(2)} deg</div>
              {room && <div>person {measure.personPx.toFixed(0)} px</div>}
            </>
          )}
          {room && (
            <button className="btn" onClick={dropBox} disabled={!free.length}>
              {free.length ? '[ drop box ]' : '[ room full ]'}
            </button>
          )}
          {room && presets.length > 0 && (
            <div>
              <button className="btn" onClick={() => setPreset((p) => (p + 1 >= presets.length ? -1 : p + 1))}>
                [ avatar: {usingPreset ? presets[preset].replace(/\.png$/, '') : 'mine'} ]
              </button>
            </div>
          )}
          <SunControls />
        </div>
      )}
    </>
  );
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// The locked camera: orthographic, fixed yaw and tilt, 1 m = k css px at 1x. Only zoom and pan
// move (View), always eased by a tween or following a finger.
function Rig({
  view,
  onMeasure,
  bubble,
  walker,
  headM,
  follow,
  avatarOpen,
}: {
  view: View;
  onMeasure?: (m: Measure) => void;
  bubble: React.RefObject<HTMLDivElement | null>;
  walker: Walker;
  headM: number;
  follow: boolean;
  avatarOpen: boolean;
}) {
  const camera = useThree((s) => s.camera) as OrthographicCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const axes = useRef({ right: new Vector3(), up: new Vector3(), base: new Vector3() });

  useLayoutEffect(() => {
    const [dx, dy, dz] = cameraDirection();
    const a = axes.current;
    a.base.set(dx * CAMERA_DISTANCE, dy * CAMERA_DISTANCE, dz * CAMERA_DISTANCE);
    camera.position.copy(a.base);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    a.right.setFromMatrixColumn(camera.matrixWorld, 0);
    a.up.setFromMatrixColumn(camera.matrixWorld, 1);
    // a resize keeps the zoom but pulls the pan back inside the new frame
    const k = pxPerMeter(size.width, size.height);
    const c = clampView(view.zoom, view.pan, size.width / 2 / k, size.height / 2 / k);
    view.zoom = c.zoom;
    view.pan = c.pan;
    invalidate();

    if (onMeasure) {
      camera.zoom = k;
      camera.updateProjectionMatrix();
      const px = (x: number, y: number, z: number) => {
        const p = new Vector3(x, y, z).project(camera);
        return [((p.x + 1) / 2) * size.width, ((1 - p.y) / 2) * size.height];
      };
      const [ax, ay] = px(0, 0, 0);
      const [bx, by] = px(1, 0, 0);
      const [fx, fy] = tileCenter(...PLAYER_TILE);
      const [, feet] = px(fx, 0, fy);
      const [, top] = px(fx, PROXY.height, fy);
      onMeasure({ k, angle: (Math.atan2(Math.abs(by - ay), Math.abs(bx - ax)) * 180) / Math.PI, personPx: feet - top });
    }
  }, [camera, size.width, size.height, invalidate, onMeasure, view]);

  // My Avatar closed (its [ x ], a swipe, the avatar tapped again): ease back out (03d2)
  const wasOpen = useRef(avatarOpen);
  useEffect(() => {
    if (wasOpen.current && !avatarOpen && view.focused) {
      const k = pxPerMeter(size.width, size.height);
      view.focused = false;
      view.moveTo(1, [0, 0], size.width / 2 / k, size.height / 2 / k);
      invalidate();
    }
    wasOpen.current = avatarOpen;
  }, [avatarOpen, view, size.width, size.height, invalidate]);

  const headPoint = useMemo(() => new Vector3(), []);
  const followUntil = useRef(0);
  useFrame((_, delta) => {
    const t = view.tween;
    if (t) {
      const p = Math.min(1, (performance.now() - t.t0) / t.dur);
      const e = easeInOut(p);
      view.zoom = t.from[0] + (t.to[0] - t.from[0]) * e;
      view.pan = [t.from[1] + (t.to[1] - t.from[1]) * e, t.from[2] + (t.to[2] - t.from[2]) * e];
      if (p >= 1) view.tween = null;
      invalidate();
    }
    const a = axes.current;
    camera.position.copy(a.base).addScaledVector(a.right, view.pan[0]).addScaledVector(a.up, view.pan[1]);
    camera.zoom = pxPerMeter(size.width, size.height) * view.zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    walker.selected = follow && view.focused; // the outline on the cutout (03y)
    // 03y2. Portrait, zoomed in: the camera follows the walking avatar, eased with a slight lag,
    // once it leaves a small dead zone, and keeps easing a moment after it stops. While My Avatar
    // is open the avatar is held at its framing spot instead of the centre.
    const now = performance.now();
    const portrait = size.width <= size.height;
    if (walker.moving) followUntil.current = now + FOLLOW.settle_s * 1000;
    if (follow && portrait && view.follow && !view.tween && view.zoom > 1.001 && now < followUntil.current) {
      const s = pxPerMeter(size.width, size.height) * view.zoom;
      const [px, py] = project([walker.pos[0], headM * 0.55, walker.pos[1]]);
      const [fx, fy] = avatarOpen ? MOVES.my_avatar_frame.portrait : [0.5, 0.5];
      const want: [number, number] = [px - ((fx - 0.5) * size.width) / s, py + ((fy - 0.5) * size.height) / s];
      const dead = [(FOLLOW.dead_zone[0] * size.width) / s, (FOLLOW.dead_zone[1] * size.height) / s];
      const ease = 1 - Math.exp(-Math.min(delta, 0.1) / FOLLOW.lag_s);
      const next = view.pan.map((p, i) => {
        const off = want[i] - p;
        return p + Math.sign(off) * Math.max(0, Math.abs(off) - dead[i]) * ease;
      }) as [number, number];
      const c = clampView(view.zoom, next, size.width / 2 / pxPerMeter(size.width, size.height), size.height / 2 / pxPerMeter(size.width, size.height));
      if (Math.hypot(c.pan[0] - view.pan[0], c.pan[1] - view.pan[1]) > 1e-5) {
        view.pan = c.pan;
        invalidate();
      } else if (!walker.moving) followUntil.current = 0;
    }
    // landscape (the whole room usually fits): only when the moving avatar nears the edge
    if (follow && !portrait && view.follow && walker.moving && !view.tween && view.zoom > 1.001) {
      headPoint.set(walker.pos[0], headM * 0.55, walker.pos[1]).project(camera);
      if (Math.abs(headPoint.x) > 1 - 2 * anim.camera_margin.x || Math.abs(headPoint.y) > 1 - 2 * anim.camera_margin.y) {
        const k = pxPerMeter(size.width, size.height);
        view.focused = false;
        view.moveTo(view.zoom, project([walker.pos[0], headM * 0.55, walker.pos[1]]), size.width / 2 / k, size.height / 2 / k);
        invalidate();
      }
    }

    // the `...` follows the head through zoom and pan
    if (bubble.current) {
      headPoint.set(walker.pos[0], headM + BUBBLE_GAP_M, walker.pos[1]).project(camera);
      bubble.current.style.left = `${((headPoint.x + 1) / 2) * size.width}px`;
      bubble.current.style.top = `${((1 - headPoint.y) / 2) * size.height}px`;
    }
  });

  return null;
}

// Pinch to zoom, drag to pan, tap to pick. Taps on the avatar zoom to it and back; in edit mode
// taps on the floor, a grid line or a wall go to onPick. Holding one finger still for
// edit_hold_seconds calls onHold (a ring fills meanwhile); moving or lifting early cancels it.
function Gestures({
  view,
  walls,
  walker,
  walkGrid,
  canWalk,
  testBox,
  onOpen,
  onAvatar,
  pickables,
  onObject,
  onBox,
  placing,
  onPlaceAt,
  headM,
  editing,
  onPick,
  onHold,
  onRing,
}: {
  view: View;
  walls: React.RefObject<Group | null>;
  walker: Walker;
  walkGrid: Grid;
  canWalk: boolean;
  testBox: React.RefObject<Mesh | null>;
  onOpen: (name: string) => void;
  onAvatar: (open: boolean) => void;
  pickables: Map<string, { pick: Pickable; mesh: Mesh }>;
  onObject: (id: string) => void;
  onBox: (id: string) => void;
  placing: boolean;
  onPlaceAt: (tile: Tile) => void;
  headM: number;
  editing: boolean;
  onPick: (p: ScenePick) => void;
  onHold?: () => void;
  onRing: (ring: HoldRing | null) => void;
}) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const latest = useRef({ editing, onPick, onHold, onRing, headM, size, walkGrid, canWalk, onOpen, onAvatar, onObject, onBox, placing, onPlaceAt });
  latest.current = { editing, onPick, onHold, onRing, headM, size, walkGrid, canWalk, onOpen, onAvatar, onObject, onBox, placing, onPlaceAt };

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let tap: { x: number; y: number; t: number } | null = null;
    let start: { zoom: number; pan: [number, number]; mid: [number, number]; dist: number } | null = null;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let hold: { x: number; y: number; timer: ReturnType<typeof setTimeout>; hush: () => void } | null = null;
    let held = false; // the hold fired: this touch is used up
    let ringKey = 0;

    const cancelHold = () => {
      if (!hold) return;
      clearTimeout(hold.timer);
      hold.hush();
      hold = null;
      latest.current.onRing(null);
    };
    const startHold = (e: PointerEvent, x: number, y: number) => {
      if (!latest.current.onHold) return;
      const timer = setTimeout(() => {
        hold = null;
        latest.current.onRing(null);
        const fire = latest.current.onHold;
        if (!fire) return;
        held = true;
        tap = null;
        start = null;
        holdDone();
        navigator.vibrate?.(20);
        fire();
      }, MOVES.edit_hold_seconds * 1000);
      hold = { x, y, timer, hush: holdStart(MOVES.edit_hold_seconds) };
      latest.current.onRing({ key: ++ringKey, x: e.clientX, y: e.clientY });
    };

    const frame = () => {
      const { width, height } = latest.current.size;
      const k = pxPerMeter(width, height);
      return { k, halfW: width / 2 / k, halfH: height / 2 / k, width, height };
    };
    const local = (e: PointerEvent | WheelEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const baseline = () => {
      const pts = [...pointers.values()];
      const mid: [number, number] = [pts.reduce((s, p) => s + p.x, 0) / pts.length, pts.reduce((s, p) => s + p.y, 0) / pts.length];
      const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
      start = { zoom: view.zoom, pan: [...view.pan], mid, dist };
    };
    const settle = () => {
      const f = frame();
      view.moveTo(view.zoom, view.pan, f.halfW, f.halfH, MOVES.ease_seconds * 0.6);
      invalidate();
    };

    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const [x, y] = local(e);
      pointers.set(e.pointerId, { x, y });
      view.tween = null;
      tap = pointers.size === 1 ? { x, y, t: performance.now() } : null;
      if (pointers.size === 1) {
        held = false;
        startHold(e, x, y);
      } else cancelHold(); // a second finger is a pinch
      baseline();
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId) || !start) return;
      const [x, y] = local(e);
      pointers.set(e.pointerId, { x, y });
      if (hold && Math.hypot(x - hold.x, y - hold.y) > MOVES.edit_hold_slop_px) cancelHold();
      if (held) return;
      if (tap && Math.hypot(x - tap.x, y - tap.y) > TAP_PX) tap = null;
      if (tap) return;
      const f = frame();
      const pts = [...pointers.values()];
      const mid: [number, number] = [pts.reduce((s, p) => s + p.x, 0) / pts.length, pts.reduce((s, p) => s + p.y, 0) / pts.length];
      let zoom = start.zoom;
      if (pts.length > 1 && start.dist > 0) {
        const raw = (start.zoom * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)) / start.dist;
        zoom = rubber(raw, MOVES.min_zoom, MOVES.max_zoom);
      }
      // keep the point under the fingers where it was
      const anchor: [number, number] = [
        start.pan[0] + (start.mid[0] - f.width / 2) / (f.k * start.zoom),
        start.pan[1] - (start.mid[1] - f.height / 2) / (f.k * start.zoom),
      ];
      const pan: [number, number] = [anchor[0] - (mid[0] - f.width / 2) / (f.k * zoom), anchor[1] + (mid[1] - f.height / 2) / (f.k * zoom)];
      const [lx, ly] = panLimit(zoom, f.halfW, f.halfH);
      view.zoom = zoom;
      view.focused = false;
      view.follow = false;
      view.pan = [rubber(pan[0], -lx, lx), rubber(pan[1], -ly, ly)];
      invalidate();
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      cancelHold();
      const tapped = !!tap && performance.now() - tap.t < TAP_MS;
      tap = null;
      if (held) {
        if (!pointers.size) held = false;
        return;
      }
      if (pointers.size) return baseline();
      start = null;
      // a tap may start a move of its own (focus on the avatar); a drag or pinch eases back inside the limits
      if (tapped) picked(e);
      else settle();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const f = frame();
      const [x, y] = local(e);
      const zoom = Math.min(MOVES.max_zoom, Math.max(MOVES.min_zoom, view.zoom * Math.exp(-e.deltaY * 0.0015)));
      const anchor: [number, number] = [view.pan[0] + (x - f.width / 2) / (f.k * view.zoom), view.pan[1] - (y - f.height / 2) / (f.k * view.zoom)];
      const pan: [number, number] = [anchor[0] - (x - f.width / 2) / (f.k * zoom), anchor[1] + (y - f.height / 2) / (f.k * zoom)];
      const c = clampView(zoom, pan, f.halfW, f.halfH);
      view.zoom = c.zoom;
      view.pan = c.pan;
      view.focused = false;
      view.follow = false;
      invalidate();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(settle, 120);
    };

    const raycaster = new Raycaster();
    const ndc = new Vector2();
    const floor = new Plane(new Vector3(0, 1, 0), 0);
    const hitPoint = new Vector3();

    function picked(e: PointerEvent) {
      const { editing, onPick, headM, size, walkGrid, canWalk, onOpen, onAvatar, onObject, onBox, placing, onPlaceAt } = latest.current;
      const player = walker.pos;
      const [x, y] = local(e);
      ndc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const ray = raycaster.ray;
      const f = frame();

      // the avatar wins (03y2): any tap inside its bounds on screen, feet to head plus a margin,
      // picks it before walls, objects or the floor behind it
      const toPx = (v: Vector3): [number, number] => [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height];
      const [feetX, feetY] = toPx(new Vector3(player[0], 0, player[1]).project(camera));
      const [, headY] = toPx(new Vector3(player[0], headM, player[1]).project(camera));
      const margin = Math.max(AVATAR_TAP.min_margin_px, AVATAR_TAP.margin_m * camera.zoom); // camera.zoom = screen px per meter
      const onAvatarSprite = Math.abs(x - feetX) <= AVATAR_TAP.half_width_m * camera.zoom + margin && y <= feetY + margin && y >= headY - margin;
      const wallHit = walls.current ? raycaster.intersectObjects(walls.current.children.filter((c) => c.userData.run), false)[0] : undefined;
      const wallT = wallHit?.distance ?? Infinity;
      const floorHit = ray.intersectPlane(floor, hitPoint);
      const floorT = floorHit ? floorHit.distanceTo(ray.origin) : Infinity;

      if (onAvatarSprite) {
        // tap the avatar: zoom in on it, or back out
        tapSound();
        if (view.focused) {
          view.focused = false;
          view.moveTo(1, [0, 0], f.halfW, f.halfH);
        } else {
          view.focused = true;
          const [px, py] = project([player[0], headM * 0.55, player[1]]);
          // My Avatar opens with this zoom: frame the avatar in the room left clear by the panel (03d2)
          const [fx, fy] = editing ? [0.5, 0.5] : f.width <= f.height ? MOVES.my_avatar_frame.portrait : MOVES.my_avatar_frame.landscape;
          const s = f.k * MOVES.focus_zoom;
          view.moveTo(MOVES.focus_zoom, [px - ((fx - 0.5) * f.width) / s, py + ((fy - 0.5) * f.height) / s], f.halfW, f.halfH);
        }
        if (!editing) onAvatar(view.focused); // My Avatar opens with the zoom, closes with it (03d2)
        invalidate();
        return;
      }

      const floorTile = (): Tile | null => (floorHit ? [Math.floor(floorHit.x + ROOM.width / 2), Math.floor(floorHit.z + ROOM.depth / 2)] : null);

      // move mode (03f): the next floor tap is where the object goes
      if (!editing && placing) {
        const tile = floorTile();
        if (tile) onPlaceAt(tile);
        return;
      }

      if (!editing) {
        // an object or a reward box (03f): the nearest one under the tap, clear picture corners skipped
        const hits = raycaster.intersectObjects([...pickables.values()].map((p) => p.mesh), false);
        for (const h of hits) {
          const entry = [...pickables.values()].find((p) => p.mesh === h.object);
          if (!entry) continue;
          const { pick } = entry;
          if (pick.kind === 'box' && h.distance > floorT + 1e-6) continue;
          if (pick.kind === 'card') {
            const [u, v] = pictureUv(h.uv?.x ?? 0.5, h.uv?.y ?? 0.5, !!pick.flip);
            if (!opaqueAt(pick.texture, u, v)) continue;
          }
          // walk beside the footprint tile nearest the avatar
          const target = pick.tiles.reduce((best, t) => (Math.hypot(t[0] - walker.tile[0], t[1] - walker.tile[1]) < Math.hypot(best[0] - walker.tile[0], best[1] - walker.tile[1]) ? t : best), pick.tiles[0] ?? pick.tile);
          tapSound();
          view.follow = true;
          walker.goBeside(walkGrid, target, canWalk, () => (pick.kind === 'box' ? onBox(pick.id) : onObject(pick.id)));
          invalidate();
          return;
        }
        // a clickable object: walk (or glitch) beside it, face it, open it
        const box = testBox.current;
        const boxHit = box && TEST_OBJECT ? raycaster.intersectObject(box, false)[0] : undefined;
        if (boxHit && boxHit.distance <= floorT + 1e-6 && TEST_OBJECT) {
          tapSound();
          view.follow = true;
          walker.goBeside(walkGrid, TEST_OBJECT.tile, canWalk, () => onOpen(TEST_OBJECT.name));
          invalidate();
          return;
        }
        // the floor: move there (a blocked or walled-off tile sends it to the nearest free one)
        if (floorHit) {
          const tile: Tile = [Math.floor(floorHit.x + ROOM.width / 2), Math.floor(floorHit.z + ROOM.depth / 2)];
          view.follow = true;
          walker.go(walkGrid, tile, canWalk);
          invalidate();
          return;
        }
        if (view.focused || view.zoom > 1.001) {
          view.focused = false;
          view.moveTo(1, [0, 0], f.halfW, f.halfH);
          invalidate();
        }
        return;
      }

      if (wallHit && wallT <= floorT) {
        const run = wallHit.object.userData.run as WallRun;
        const along = run.axis === 'x' ? wallHit.point.x + ROOM_RULES.size[0] / 2 : wallHit.point.z + ROOM_RULES.size[1] / 2;
        const pos = Math.min(run.to - 1, Math.max(run.from, Math.floor(along)));
        onPick({ kind: 'edge', edge: run.axis === 'x' ? [pos, run.line, 'x'] : [run.line, pos, 'z'] });
        return;
      }
      if (floorHit) {
        const p = pickOnFloor(floorHit.x, floorHit.z, LINE_PICK_PX / (f.k * view.zoom));
        const tile = floorTile();
        onPick(p.kind === 'floor' && tile ? { kind: 'floor', tile } : p);
        return;
      }
      onPick({ kind: 'none' });
    }

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      clearTimeout(wheelTimer);
      cancelHold();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl, camera, view, walls, invalidate, walker, testBox, pickables]);

  return null;
}

// three's own lights (the dropped boxes use them) follow the same sun as the surface shaders.
// Physical units: intensity pi lights a lambert surface at its own color.
function SunLights() {
  const sun = useSyncExternalStore(subscribeSun, getSun);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [sun, invalidate]);
  const dir = sunDirection(sun.azimuth, sun.elevation).multiplyScalar(10);
  return (
    <>
      <ambientLight intensity={(sun.ambient / EXPOSURE) * Math.PI} />
      <directionalLight position={dir} intensity={(sun.sun / EXPOSURE) * Math.PI} />
    </>
  );
}

// ?debug=cam: turn the sun around the room. The numbers can go straight into camera.json `light`.
function SunControls() {
  const sun = useSyncExternalStore(subscribeSun, getSun);
  const slider = (key: keyof Sun, label: string, min: number, max: number, step: number) => (
    <label className="debug-slider">
      <span>
        {label} {sun[key].toFixed(step < 1 ? 2 : 0)}
      </span>
      <input type="range" min={min} max={max} step={step} value={sun[key]} onChange={(e) => setSun({ [key]: Number(e.target.value) })} />
    </label>
  );
  return (
    <div className="debug-sun">
      <div>sun</div>
      {slider('azimuth', 'turn', 0, 360, 1)}
      {slider('elevation', 'height', 2, 90, 1)}
      {slider('sun', 'sun', 0, 1.5, 0.01)}
      {slider('ambient', 'fill', 0, 1.5, 0.01)}
      <button className="btn" onClick={() => setSun(SUN_DEFAULT)}>
        [ reset sun ]
      </button>
    </div>
  );
}

// The floor plane with its grid; a texture replaces the gray when one is set.
function Floor({ grid, url }: { grid: number; url?: string }) {
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const material = useMemo(() => {
    const m = surfaceMaterial({ color: FLOOR.color, grid: FLOOR.grid_opacity, lit: true });
    m.depthWrite = false;
    return m;
  }, []);
  const map = useTexture(url);
  useEffect(() => {
    setLook(material, { map });
    invalidate();
  }, [material, map, invalidate]);
  setLook(material, { grid, dpr });

  return (
    <mesh rotation-x={-Math.PI / 2} material={material} renderOrder={-2}>
      <planeGeometry args={[FLOOR_SIZE, FLOOR_SIZE]} />
    </mesh>
  );
}

let shadowTexture: CanvasTexture | null = null;
// Soft round floor shadow, shared by the avatar and the boxes.
function softShadow(): CanvasTexture {
  if (shadowTexture) return shadowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.25)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  shadowTexture = new CanvasTexture(c);
  return shadowTexture;
}

// A 0.5 m cardboard box that falls onto its tile, bounces a little, and thuds.
function DropBox({ tile }: { tile: [number, number] }) {
  const [x, z] = tileCenter(...tile);
  const mesh = useRef<Mesh>(null);
  const shadow = useRef<Mesh>(null);
  const state = useRef({ y: BOX_DROP + BOX_SIZE / 2, v: 0, bounces: 0, done: false });
  const invalidate = useThree((s) => s.invalidate);

  useFrame((_, delta) => {
    const b = state.current;
    if (b.done) return;
    const dt = Math.min(delta, 1 / 30);
    const rest = BOX_SIZE / 2;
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
    if (mesh.current) mesh.current.position.y = b.y;
    if (shadow.current) {
      const lift = (b.y - rest) / BOX_DROP;
      shadow.current.scale.setScalar(1 + lift * 0.6);
      (shadow.current.material as MeshBasicMaterial).opacity = 1 - lift * 0.7;
    }
    if (!b.done) invalidate();
  });

  return (
    <group position={[x, 0, z]}>
      <mesh ref={shadow} rotation-x={-Math.PI / 2} position-y={0.002} renderOrder={0}>
        <planeGeometry args={[BOX_SIZE * 1.7, BOX_SIZE * 1.7]} />
        <meshBasicMaterial map={softShadow()} transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={mesh} position-y={state.current.y}>
        <boxGeometry args={[BOX_SIZE, BOX_SIZE, BOX_SIZE]} />
        <meshLambertMaterial color="#c49a6c" />
      </mesh>
    </group>
  );
}

// ?debug=cam: a 1 m cube with a corner on the origin, and the red player proxy on the player tile.
function DebugShapes() {
  const [px, pz] = tileCenter(...PLAYER_TILE);
  const cube = useMemo(() => new EdgesGeometry(new BoxGeometry(1, 1, 1)), []);
  const proxy = useMemo(() => new EdgesGeometry(new BoxGeometry(PROXY.width, PROXY.height, PROXY.depth)), []);
  return (
    <>
      <lineSegments geometry={cube} position={[-0.5, 0.5, -0.5]} renderOrder={3}>
        <lineBasicMaterial color="#1a4cff" depthTest={false} />
      </lineSegments>
      <group position={[px, PROXY.height / 2, pz]} rotation-y={YAW}>
        <mesh renderOrder={2}>
          <boxGeometry args={[PROXY.width, PROXY.height, PROXY.depth]} />
          <meshBasicMaterial color="#ff2020" transparent opacity={0.2} depthWrite={false} />
        </mesh>
        <lineSegments geometry={proxy} renderOrder={3}>
          <lineBasicMaterial color="#ff2020" depthTest={false} />
        </lineSegments>
      </group>
    </>
  );
}
