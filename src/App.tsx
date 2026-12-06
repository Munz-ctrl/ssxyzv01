import type { User } from '@supabase/supabase-js';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import cubeRules from '../config/cubes.json';
import { VERSION_LINE } from './config';
import { levelFor } from '../shared/level';
import { applyWallOps, setTexture, type Edge, type Room, type SurfaceTarget, type WallOp } from '../shared/room';
import { CornerMenu, type Corner } from './components/CornerMenu';
import { Nav, type Window } from './components/Nav';
import { RewardOverlay, rewardFrom, type Reward } from './components/RewardOverlay';
import { ObjectPanel } from './components/ObjectPanel';
import { RoomEditor, type ObjectChoice, type Selection, type SurfaceChoice } from './components/RoomEditor';
import { CloseX, Sheet } from './components/Sheet';
import {
  animationNews,
  avatarStatus,
  chooseAvatar,
  presetUrl,
  type ApiResult,
  describeSurface,
  discardAvatar,
  editWalls,
  keepAvatar,
  loadGame,
  loadObjects,
  makeObject,
  objectAct,
  objectFromDump,
  objectFromMemory,
  objectStatus,
  type ObjectAction,
  type ObjectOffer,
  type PlacedObject,
  photoSurface,
  requestWalk,
  SESSION_ENDED,
  setSurfacePreset,
  surfaceStatus,
  textureUrls,
  type Game,
} from './lib/data';
import { installTapSound, levelUp, unbox } from './lib/sfx';
import { supabase } from './lib/supabase';
import { installNoCallout } from './lib/swipe';
import { Admin } from './screens/Admin';
import { Auth } from './screens/Auth';
import { History } from './screens/History';
import { Home, readDraft } from './screens/Home';
import { Memory } from './screens/Memory';
import { MissionCenter } from './screens/MissionCenter';
import { MyAvatar, type AvatarChoice } from './screens/MyAvatar';
import { Reset } from './screens/Reset';
import { ROOM_RULES, type ScenePick } from './scene/camera';
import type { Tile } from '../shared/walk';

// three.js is a big chunk: load it after the first paint so sign in stays fast
const Scene = lazy(() => import('./scene/Scene'));

// What the window slot shows. 'default' = nothing in portrait, the mission center in landscape.
type Panel = Window | 'avatar' | 'default' | null;
const POLL_MS = 3000;
const NOTE_MS = 4000;
const GRID_KEY = 'ssx-v0-grid';

const sameEdge = (a: Edge, b: Edge) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const message = (err: unknown) => (err instanceof Error ? err.message : 'something broke. try again.');

const LANDSCAPE = '(orientation: landscape)';
const subscribeLandscape = (cb: () => void) => {
  const m = window.matchMedia(LANDSCAPE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const isLandscape = () => window.matchMedia(LANDSCAPE).matches;

function readGrid(): boolean {
  try {
    return localStorage.getItem(GRID_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Panel>('default');
  const [inputOpen, setInputOpen] = useState(() => !!readDraft());
  const [corner, setCorner] = useState<Corner | null>(null);
  const landscape = useSyncExternalStore(subscribeLandscape, isLandscape);
  // the cube count and level bar as shown: they lag the truth while the overlay counts up
  const [shown, setShown] = useState({ wallet: 0, lifetime: 0 });
  const [reward, setReward] = useState<Reward | null>(null);
  const rewardKey = useRef(0);
  const counting = useRef(false);
  const [notice, setNotice] = useState('');
  const [resetting, setResetting] = useState(() => window.location.pathname === '/reset');
  const [adminPage, setAdminPage] = useState(() => window.location.pathname === '/admin');
  const [opened, setOpened] = useState<string | null>(null); // a clickable object the avatar walked to (03d)
  const newsFor = useRef<string | null>(null);
  const truth = useRef({ wallet: 0, lifetime: 0 });
  const signedIn = useRef(false);
  const leaving = useRef(false);
  const [avatarJob, setAvatarJob] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [avatarNote, setAvatarNote] = useState('');
  const [reviewing, setReviewing] = useState(false);
  // a belt pick shows in the room at once, before the server and the reload catch up (03d2)
  const [picked, setPicked] = useState<{ url: string; heightM: number } | null>(null);

  // room edit mode (brief 02d)
  const [editing, setEditing] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [textures, setTextures] = useState<Record<string, string>>({});
  const [selection, setSelection] = useState<Selection>(null);
  const [grid, setGrid] = useState(readGrid);
  const [surfaceJob, setSurfaceJob] = useState<string | null>(null);
  const [roomNote, setRoomNote] = useState('');
  const pending = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [floorTile, setFloorTile] = useState<Tile | null>(null);

  // objects (brief 03f)
  const [objects, setObjects] = useState<PlacedObject[] | undefined>(undefined);
  const [objectJobs, setObjectJobs] = useState<{ id: string; box: boolean }[]>([]);
  const [openObject, setOpenObject] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [objectNote, setObjectNote] = useState('');
  const [objectBusy, setObjectBusy] = useState(false);

  useEffect(() => installTapSound(), []);
  useEffect(() => installNoCallout(), []);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user ?? null;
      // a sign out the player did not ask for means the session expired or was ended elsewhere
      if (!next && signedIn.current && !leaving.current) setNotice(SESSION_ENDED);
      if (next) setNotice('');
      signedIn.current = !!next;
      leaving.current = false;
      if (event === 'SIGNED_OUT') {
        setPanel('default');
        setCorner(null);
        setReward(null);
      }
      if (event === 'PASSWORD_RECOVERY') setResetting(true);
      setUser((prev) => (prev && next && prev.id === next.id ? prev : next));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Ends the session on this device only; other devices stay signed in.
  const signOut = useCallback(() => {
    leaving.current = true;
    void supabase.auth.signOut({ scope: 'local' });
  }, []);

  // While the overlay counts up, the shown totals are left to it; it snaps to the truth when it ends.
  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const next = await loadGame(user);
      setGame(next);
      setError('');
      truth.current = { wallet: next.wallet, lifetime: next.lifetime };
      if (!counting.current) setShown(truth.current);
    } catch {
      setError('could not load. check your connection.');
    }
  }, [user]);

  useEffect(() => {
    setGame(null);
    setAvatarJob(null);
    setMaking(false);
    setAvatarNote('');
    setEditing(false);
    setSelection(null);
    setRoom(null);
    setSurfaceJob(null);
    setObjects(undefined);
    setObjectJobs([]);
    setOpenObject(null);
    setMoving(null);
    void refresh();
  }, [refresh]);

  // Objects come from /api/objects (pictures are signed there). Jobs still working are picked up.
  const reloadObjects = useCallback(async () => {
    if (!user) return;
    const view = await loadObjects();
    setObjects(view.objects);
    setObjectJobs((jobs) => {
      const next = [...jobs];
      for (const j of view.jobs) if (!next.some((x) => x.id === j.id)) next.push({ id: j.id, box: !!j.room_object_id });
      return next;
    });
  }, [user]);

  useEffect(() => {
    void reloadObjects();
  }, [reloadObjects]);

  useEffect(() => {
    if (!objectNote) return;
    const timer = setTimeout(() => setObjectNote(''), NOTE_MS);
    return () => clearTimeout(timer);
  }, [objectNote]);

  // Each poll moves every object job one step on the server; a finished one reloads the room.
  const jobKey = objectJobs.map((j) => j.id).join(',');
  useEffect(() => {
    if (!jobKey) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const ids = jobKey.split(',');
      const finished: string[] = [];
      for (const id of ids) {
        try {
          const job = await objectStatus(id);
          if (job.status === 'working') continue;
          finished.push(id);
          if (job.status === 'failed') setObjectNote(job.error ?? 'that did not work. try again.');
        } catch {
          // try again next poll
        }
      }
      if (stopped) return;
      if (finished.length) {
        setObjectJobs((jobs) => jobs.filter((j) => !finished.includes(j.id)));
        await Promise.all([reloadObjects(), refresh()]);
      } else timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [jobKey, reloadObjects, refresh]);

  const objectStarted = useCallback((jobId: string, box = false) => {
    setObjectJobs((jobs) => (jobs.some((j) => j.id === jobId) ? jobs : [...jobs, { id: jobId, box }]));
  }, []);

  // optimistic: the room shows the change at once; a failure says why and reloads
  const actOn = useCallback(
    async (id: string, action: ObjectAction, tile?: Tile | null, local?: (o: PlacedObject) => PlacedObject | null) => {
      if (local) setObjects((os) => os?.flatMap((o) => (o.id === id ? (local(o) ?? []) : [o])));
      try {
        return await objectAct(id, action, tile);
      } catch (err) {
        setObjectNote(message(err));
        await reloadObjects();
        return null;
      }
    },
    [reloadObjects],
  );

  // the scene set an object without a tile down near the avatar
  const dropObject = useCallback(
    (id: string, tile: Tile) => void actOn(id, 'drop', tile, (o) => ({ ...o, tile })),
    [actOn],
  );

  // the avatar reached a reward box: open it, or say it is still being made
  const openBox = useCallback(
    async (id: string) => {
      const r = await actOn(id, 'open');
      if (!r) return;
      if (r.waiting) return setObjectNote('still making what is inside. check back soon.');
      unbox();
      await reloadObjects();
    },
    [actOn, reloadObjects],
  );

  async function panelAct(action: ObjectAction | 'move') {
    const id = openObject;
    if (!id || objectBusy) return;
    if (action === 'move') {
      setMoving(id);
      setOpenObject(null);
      return;
    }
    setObjectBusy(true);
    const local =
      action === 'rotate'
        ? (o: PlacedObject) => ({ ...o, rotation: (o.rotation + 90) % 360 })
        : action === 'store'
          ? (o: PlacedObject) => ({ ...o, state: 'stored' as const, tile: null })
          : action === 'remove'
            ? () => null
            : undefined;
    const r = await actOn(id, action as ObjectAction, null, local);
    if (r && (action === 'store' || action === 'remove')) setOpenObject(null);
    setObjectBusy(false);
  }

  const placeAt = useCallback(
    async (tile: Tile) => {
      const id = moving;
      setMoving(null);
      if (!id) return;
      await actOn(id, 'move', tile, (o) => ({ ...o, tile }));
    },
    [moving, actOn],
  );

  // the receipt's offer: the photo that came with the input joins the space
  const takeOffer = useCallback(
    async (offer: ObjectOffer): Promise<string | null> => {
      try {
        const r = await objectFromDump(offer.dump_id);
        objectStarted(r.job_id);
        void refresh();
        return null;
      } catch (err) {
        return message(err);
      }
    },
    [objectStarted, refresh],
  );

  async function addObject(choice: ObjectChoice): Promise<boolean> {
    try {
      const r = await makeObject({ ...choice, tile: floorTile });
      objectStarted(r.job_id);
      setRoomNote('making it. it shows up here when it is ready.');
      void refresh();
      return true;
    } catch (err) {
      setRoomNote(message(err));
      return false;
    }
  }

  const placeFromMemory = useCallback(
    async (memoryId: string): Promise<string | null> => {
      try {
        const r = await objectFromMemory(memoryId);
        if (r.job_id) objectStarted(r.job_id);
        await Promise.all([reloadObjects(), refresh()]);
        return null;
      } catch (err) {
        return message(err);
      }
    },
    [objectStarted, reloadObjects, refresh],
  );

  const placeStored = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        await objectAct(id, 'place');
        await reloadObjects();
        return null;
      } catch (err) {
        return message(err);
      }
    },
    [reloadObjects],
  );

  // the room follows the server copy, except while an edit is still on its way
  const serverRoom = game?.room ?? null;
  useEffect(() => {
    if (serverRoom && pending.current === 0) setRoom(serverRoom);
  }, [serverRoom]);

  useEffect(() => {
    if (!room) return;
    let live = true;
    void textureUrls(room).then((urls) => live && setTextures((t) => ({ ...t, ...urls })));
    return () => {
      live = false;
    };
  }, [room]);

  useEffect(() => {
    if (!roomNote) return;
    const timer = setTimeout(() => setRoomNote(''), NOTE_MS);
    return () => clearTimeout(timer);
  }, [roomNote]);

  useEffect(() => {
    try {
      localStorage.setItem(GRID_KEY, grid ? 'on' : 'off');
    } catch {
      // private windows: the choice just will not persist
    }
  }, [grid]);

  const resumableSurface = game?.surfaceJob ?? null;
  useEffect(() => {
    if (resumableSurface) setSurfaceJob((j) => j ?? resumableSurface);
  }, [resumableSurface]);

  // a texture job: each poll moves it one step on the server
  useEffect(() => {
    if (!surfaceJob) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const job = await surfaceStatus(surfaceJob);
        if (stopped) return;
        if (job.status === 'working') {
          timer = setTimeout(tick, POLL_MS);
          return;
        }
        if (job.status === 'failed') setRoomNote(job.error ?? 'that did not work. try again.');
        if (job.room && pending.current === 0) setRoom(job.room);
        await refresh();
        setSurfaceJob(null);
      } catch {
        if (!stopped) timer = setTimeout(tick, POLL_MS * 2);
      }
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [surfaceJob, refresh]);

  // Room edits show at once and go to the server one after another. A failed one reloads the room.
  const send = useCallback(
    (next: Room, call: () => Promise<{ room: Room }>) => {
      setRoom(next);
      pending.current += 1;
      queue.current = queue.current.then(async () => {
        let failed = false;
        try {
          const result = await call();
          if (pending.current === 1) setRoom(result.room);
        } catch (err) {
          setRoomNote(message(err));
          failed = true;
        }
        pending.current -= 1;
        // the server copy wins again once nothing else is on its way
        if (failed && pending.current === 0) await refresh();
      });
    },
    [refresh],
  );

  function changeWalls(ops: WallOp[]) {
    if (!room) return;
    try {
      send(applyWallOps(room, ops, ROOM_RULES), () => editWalls(ops));
    } catch (err) {
      setRoomNote(message(err));
    }
  }

  async function changeSurface(target: SurfaceTarget, choice: SurfaceChoice): Promise<boolean> {
    if (!room) return false;
    try {
      if ('preset' in choice) {
        send(setTexture(room, target, choice.preset === 'plain' ? null : `preset:${choice.preset}`), () => setSurfacePreset(target, choice.preset));
        return true;
      }
      const start = 'prompt' in choice ? await describeSurface(target, choice.prompt) : await photoSurface(target, choice.photo);
      setSurfaceJob(start.job_id);
      return true;
    } catch (err) {
      setRoomNote(message(err));
      return false;
    }
  }

  function pick(p: ScenePick) {
    if (!editing) return;
    if (p.kind === 'floor') {
      // the same tile again lets go; another tile moves the selection there
      const again = selection === 'floor' && (!p.tile || (floorTile && floorTile[0] === p.tile[0] && floorTile[1] === p.tile[1]));
      setSelection(again ? null : 'floor');
      setFloorTile(again ? null : (p.tile ?? null));
    }
    else if (p.kind === 'edge') setSelection((s) => (s && s !== 'floor' && sameEdge(s, p.edge) ? null : p.edge));
    else setSelection(null);
  }

  function leaveEdit() {
    setEditing(false);
    setSelection(null);
  }

  // pick up an avatar job that was still working when the app was closed
  const resumable = game?.avatarJob ?? null;
  useEffect(() => {
    if (resumable) setAvatarJob((j) => j ?? resumable);
  }, [resumable]);

  // Each poll moves the job one step on the server. Done or failed: reload so the room updates.
  useEffect(() => {
    if (!avatarJob) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const job = await avatarStatus(avatarJob);
        if (stopped) return;
        if (job.status === 'working') {
          timer = setTimeout(tick, POLL_MS);
          return;
        }
        if (job.status === 'failed') setAvatarNote(job.error ?? 'that did not work. try again.');
        await refresh();
        setAvatarJob(null);
      } catch {
        if (!stopped) timer = setTimeout(tick, POLL_MS * 2);
      }
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [avatarJob, refresh]);

  const avatarStarted = useCallback((jobId: string) => {
    setAvatarNote('');
    setMaking(false);
    setAvatarJob(jobId);
    setPanel('default');
  }, []);

  // keep, or put the old one back and open the maker again
  async function review(keep: boolean) {
    const avatar = game?.avatar;
    if (!avatar || reviewing) return;
    setReviewing(true);
    try {
      await (keep ? keepAvatar(avatar.id) : discardAvatar(avatar.id));
      await refresh();
      if (!keep) openAvatarMaker();
    } catch (err) {
      setAvatarNote(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setReviewing(false);
    }
  }

  // The receipt overlay: shown totals start from where they are and count up with it.
  const showReward = useCallback(
    (result: ApiResult) => {
      counting.current = true;
      setReward(rewardFrom(result, ++rewardKey.current));
      void refresh();
      if (result.boxes) void reloadObjects(); // a finished main quest dropped a reward box (03f)
    },
    [refresh, reloadObjects],
  );

  // Once per sign in: overdue walk requests are refunded and a sheet that went live is announced
  // (`your walk is ready`). Quiet when there is nothing, or before the 03d migration.
  useEffect(() => {
    if (!user || !game || newsFor.current === user.id) return;
    newsFor.current = user.id;
    animationNews()
      .then((r) => r.receipt.length && showReward(r))
      .catch(() => {});
  }, [user, game, showReward]);

  const askWalk = useCallback(async () => {
    await requestWalk();
    await refresh();
  }, [refresh]);

  const tickReward = useCallback((n: number) => {
    setShown((s) => {
      const thresholds = cubeRules.levels.thresholds;
      if (levelFor(s.lifetime + n, thresholds).level > levelFor(s.lifetime, thresholds).level) levelUp();
      return { wallet: s.wallet + n, lifetime: s.lifetime + n };
    });
  }, []);

  const closeReward = useCallback(() => {
    counting.current = false;
    setReward(null);
    setShown(truth.current);
  }, []);

  function openAvatarMaker() {
    setMaking(true);
    setCorner(null);
    setInputOpen(false);
    setPanel('avatar');
  }

  // My Avatar (03d2): the avatar tap opens it with the zoom; closing it eases the camera back
  const avatarTapped = useCallback((open: boolean) => {
    setMaking(false);
    setCorner(null);
    setInputOpen(false);
    setPanel(open ? 'avatar' : 'default');
  }, []);

  async function switchAvatar(choice: AvatarChoice) {
    const url = 'preset' in choice ? presetUrl(choice.preset) : choice.avatar.url;
    setPicked({ url, heightM: 'preset' in choice ? 1.8 : choice.avatar.heightM });
    try {
      await chooseAvatar('preset' in choice ? { preset: choice.preset } : { avatar_id: choice.avatar.id });
      await refresh();
    } catch (err) {
      setAvatarNote(message(err));
    } finally {
      setPicked(null);
    }
  }

  function toggleWindow(w: Window) {
    setCorner(null);
    setInputOpen(false);
    setPanel((p) => {
      const current = p === 'default' ? (landscape ? 'missions' : null) : p;
      return current === w ? null : w;
    });
  }

  function openInput() {
    setCorner(null);
    setPanel('default');
    setInputOpen(true);
  }

  // closing input brings the default back: the room in portrait, the mission center in landscape
  function closeInput() {
    setInputOpen(false);
    setPanel('default');
  }

  function sent(result: ApiResult) {
    closeInput();
    showReward(result);
  }

  function enterEdit() {
    setCorner(null);
    setOpenObject(null);
    setMoving(null);
    setInputOpen(false);
    setReward(null);
    counting.current = false;
    setShown(truth.current);
    setEditing(true);
  }

  const leaveReset = useCallback(() => {
    window.history.replaceState(null, '', '/');
    setResetting(false);
  }, []);

  if (user === undefined) return <Shell />;
  if (adminPage && user) {
    return (
      <Shell>
        <Admin
          onExit={() => {
            window.history.replaceState(null, '', '/');
            setAdminPage(false);
          }}
        />
      </Shell>
    );
  }
  if (resetting) {
    return (
      <Shell>
        <Reset signedIn={!!user} onDone={leaveReset} />
      </Shell>
    );
  }
  if (!user) {
    return (
      <Shell>
        <Auth notice={notice} />
      </Shell>
    );
  }

  const { level, progress } = levelFor(shown.lifetime, cubeRules.levels.thresholds);
  const avatar = game?.avatar ?? null;
  const unreviewed = !!avatar && !avatar.approved && !avatarJob;
  const name = game?.handle ?? (user.email ?? '').split('@')[0].toLowerCase();

  // one window slot: input wins it, then the open window (landscape defaults to the mission center)
  const slot: Panel = editing ? null : inputOpen ? null : panel === 'default' ? (landscape ? 'missions' : null) : panel;
  // landscape keeps [ + ] beside a panel, except My Avatar: there it would sit on the zoomed avatar
  const plusShown = !editing && !inputOpen && (landscape ? slot !== 'avatar' : !slot);
  const avatarSheet = slot === 'avatar' && game;
  // who stands in the room: a belt pick on its way, your active avatar, a preset, or the placeholder
  const standing = picked ?? (avatar ? { url: avatar.url, heightM: avatar.heightM } : game?.preset ? { url: presetUrl(game.preset), heightM: 1.8 } : null);
  const panelObject = openObject && !editing && !slot && !moving ? (objects?.find((o) => o.id === openObject && o.state === 'placed') ?? null) : null;
  const movingObject = moving && !editing ? (objects?.find((o) => o.id === moving) ?? null) : null;
  const makingObject = objectJobs.some((j) => !j.box);

  return (
    <Shell
      room
      scene={{
        avatarUrl: standing?.url,
        avatarHeight: standing?.heightM,
        working: !!avatarJob,
        layout: room ?? undefined,
        textures,
        editing,
        grid,
        selected: selection,
        onPick: pick,
        onHoldEdit: game && room ? enterEdit : undefined,
        sheets: picked ? {} : game?.sheets,
        onAvatar: game ? avatarTapped : undefined,
        avatarOpen: slot === 'avatar',
        onOpen: setOpened,
        opened: opened && !editing && !slot ? opened : null,
        onCloseObject: () => (setOpened(null), setOpenObject(null)),
        objects,
        openObject: panelObject?.id ?? null,
        onObject: (id) => (setOpened(null), setOpenObject(id)),
        onBox: (id) => void openBox(id),
        onDropObject: dropObject,
        placing: !!movingObject,
        onPlaceAt: (t) => void placeAt(t),
      }}
      hud={[`user · ${name}`, game?.location ? `location · ${game.location}` : '']}
      hudAction={
        !editing ? (
          <CornerMenu
            open={corner}
            onOpen={setCorner}
            signOut={signOut}
          />
        ) : null
      }
    >
      {!editing && <Nav open={slot} onToggle={toggleWindow} />}

      <main className={`stage ${editing ? 'editing' : ''}`}>
        {error && <p className="error">{error}</p>}
        {plusShown && (
          <button className="plus" onClick={openInput} aria-label="new input">
            [ + ]
          </button>
        )}
        {!editing && <Home open={inputOpen} onClose={closeInput} onSent={sent} />}
        {editing && room && (
          <RoomEditor
            room={room}
            selection={selection}
            grid={grid}
            wallet={game?.wallet ?? 0}
            busy={!!surfaceJob}
            note={roomNote}
            onGrid={setGrid}
            onWalls={changeWalls}
            onSurface={changeSurface}
            onDone={leaveEdit}
            floorTile={floorTile}
            onAddObject={addObject}
          />
        )}
        {game && slot === 'missions' && <MissionCenter game={game} onDone={showReward} onChanged={refresh} onClose={() => setPanel(null)} />}
        {game && slot === 'memory' && (
          <Memory game={game} onChanged={refresh} onClose={() => setPanel(null)} objects={objects} onPlace={placeFromMemory} onPlaceStored={placeStored} />
        )}
        {game && slot === 'history' && <History game={game} onClose={() => setPanel(null)} />}
        {avatarSheet && (
          <MyAvatar
            game={game}
            start={making ? 'new' : 'home'}
            working={!!avatarJob}
            onClose={() => setPanel('default')}
            onDone={showReward}
            onChanged={refresh}
            onSwitch={(c) => void switchAvatar(c)}
            onStarted={avatarStarted}
            walk={{ live: !!game.sheets.walk, request: game.walkRequest, price: cubeRules.costs.walk_animation, wallet: game.wallet }}
            onRequestWalk={askWalk}
          />
        )}
        {movingObject && !slot && !inputOpen && (
          <div className="review">
            <span>tap a free tile for {movingObject.object?.name ?? 'it'}</span>
            <button className="btn" onClick={() => setMoving(null)}>
              [ cancel ]
            </button>
          </div>
        )}
        {!movingObject && !editing && !slot && !inputOpen && (objectNote || makingObject) && !(unreviewed || avatarNote) && (
          <div className="review">
            <span>{objectNote || 'making your object...'}</span>
            {objectNote && (
              <button className="btn" onClick={() => setObjectNote('')}>
                [ ok ]
              </button>
            )}
          </div>
        )}
        {!movingObject && !editing && !slot && !inputOpen && (unreviewed || avatarNote) && (
          <div className="review">
            {avatarNote ? (
              <>
                <span>{avatarNote}</span>
                <button className="btn" onClick={() => setAvatarNote('')}>
                  [ ok ]
                </button>
              </>
            ) : (
              <>
                <span>your avatar</span>
                <button className="btn" onClick={() => void review(true)} disabled={reviewing}>
                  [ keep ]
                </button>
                <button className="btn" onClick={() => void review(false)} disabled={reviewing}>
                  [ try again ]
                </button>
              </>
            )}
          </div>
        )}
        {opened && !editing && !slot && (
          <div className="object-panel">
            <div className="card-head">
              <span>{opened}</span>
              <CloseX onClose={() => setOpened(null)} />
            </div>
            <p className="empty">coming soon</p>
          </div>
        )}
        {panelObject && (
          <ObjectPanel key={panelObject.id} item={panelObject} game={game} busy={objectBusy} onAct={(a) => void panelAct(a)} onClose={() => setOpenObject(null)} />
        )}
        {reward && !editing && <RewardOverlay key={reward.key} reward={reward} onTick={tickReward} onClose={closeReward} onOffer={takeOffer} />}
      </main>

      <footer className="bar">
        <div className="progress" title="progress to the next level">
          <div className="fill" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="level">lv {level}</span>
        <span className="cubes">🧊 {shown.wallet}</span>
      </footer>
    </Shell>
  );
}

interface ShellProps {
  hud?: string[];
  hudAction?: React.ReactNode;
  room?: boolean;
  scene?: Omit<React.ComponentProps<typeof Scene>, 'room'>;
  children?: React.ReactNode;
}

function Shell({ hud = [], hudAction, room = false, scene, children }: ShellProps) {
  return (
    <div className="app">
      <Suspense fallback={null}>
        <Scene room={room} {...scene} />
      </Suspense>
      <header className="hud">
        <div>{VERSION_LINE}</div>
        {hud.map((line, i) => (
          <div key={i}>{line || '\u00a0'}</div>
        ))}
        {hudAction}
      </header>
      {children}
    </div>
  );
}
