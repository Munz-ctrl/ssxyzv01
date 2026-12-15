import { useState } from 'react';
import cubeRules from '../../config/cubes.json';
import objectsConfig from '../../config/objects.json';
import { edgeId, type Edge, type Room, type SurfaceTarget, type WallOp } from '../../shared/room';
import { isLive, ITEM_PRICE, PRESETS, type InputPhoto } from '../lib/data';
import type { Tile } from '../../shared/walk';
import { ROOM_RULES } from '../scene/camera';
import { CloseX } from './Sheet';
import { Cubes } from './Cube';

const HEIGHTS = Object.entries(ROOM_RULES.heights) as [string, number][];
const SURFACE_COST = cubeRules.costs.surface;
const PROMPT_MAX = 160;

export type Selection = Edge | 'floor' | null;

export type SurfaceChoice = { preset: string } | { prompt: string } | { photo: File };
export type ObjectChoice = { prompt: string } | { photo: InputPhoto } | { starter: string };

// The free starter objects (03y3), shown above the sheet's options.
const STARTERS = objectsConfig.starters.list as { key: string; name: string; picture: string }[];

interface Props {
  room: Room;
  selection: Selection;
  grid: boolean;
  wallet: number;
  busy: boolean; // a texture is being made
  note: string;
  onGrid: (on: boolean) => void;
  onWalls: (ops: WallOp[]) => void;
  onSurface: (target: SurfaceTarget, choice: SurfaceChoice) => Promise<boolean>;
  onDone: () => void;
  floorTile?: Tile | null; // the floor tile tapped (03f)
  onAddObject?: (choice: ObjectChoice) => Promise<boolean>;
}

const sameEdge = (a: Edge, b: Edge) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function heightLabel(h: number | 'backdrop') {
  if (h === 'backdrop') return 'backdrop';
  const name = HEIGHTS.find(([, v]) => Math.abs(v - h) < 1e-6)?.[0];
  return name ? `${name}, ${h} m` : `${h} m`;
}

// The thin bar at the bottom in edit mode: what is selected and what you can do with it.
export function RoomEditor({ room, selection, grid, wallet, busy, note, onGrid, onWalls, onSurface, onDone, floorTile, onAddObject }: Props) {
  const [sheet, setSheet] = useState(false);
  const [adding, setAdding] = useState(false);
  const [allWalls, setAllWalls] = useState(false);

  const edge = selection && selection !== 'floor' ? selection : null;
  const wall = edge ? room.walls.find((w) => sameEdge(w.edge, edge)) : undefined;

  let label = 'tap a line, a wall or the floor';
  if (selection === 'floor') label = floorTile ? `floor · tile ${floorTile[0]}, ${floorTile[1]}` : 'floor';
  else if (wall) label = `wall, ${heightLabel(wall.height)}`;
  else if (edge) label = 'grid line';

  const target: SurfaceTarget | null = selection === 'floor' ? 'floor' : wall ? (allWalls ? 'all_walls' : edgeId(wall.edge)) : null;
  const canTexture = selection === 'floor' || !!wall;

  return (
    <div className="editdock">
      {sheet && canTexture && target && (
        <SurfaceSheet
          target={target}
          isWall={!!wall}
          allWalls={allWalls}
          setAllWalls={setAllWalls}
          wallet={wallet}
          busy={busy}
          onClose={() => setSheet(false)}
          onPick={async (choice) => {
            if (await onSurface(target, choice)) setSheet(false);
          }}
        />
      )}
      {adding && selection === 'floor' && floorTile && onAddObject && (
        <ObjectSheet
          wallet={wallet}
          onClose={() => setAdding(false)}
          onMake={async (choice) => {
            if (await onAddObject(choice)) setAdding(false);
          }}
        />
      )}
      <div className="editbar">
        <div className="row">
          <span className="edit-label">{busy ? 'making a texture...' : note || label}</span>
          <span className="edit-tools">
            <button className="link" onClick={() => onGrid(!grid)}>
              [ grid {grid ? 'on' : 'off'} ]
            </button>
            <CloseX onClose={onDone} label="leave edit mode" />
          </span>
        </div>
        {(edge || selection === 'floor') && (
          <div className="edit-actions">
            {edge && !wall && (
              <button className="link" onClick={() => onWalls([{ op: 'add', edge }])}>
                [ add wall ]
              </button>
            )}
            {wall && (
              <>
                <button className="link" onClick={() => onWalls([{ op: 'remove', edge: wall.edge }])}>
                  [ remove ]
                </button>
                {HEIGHTS.map(([name, h]) => (
                  <button
                    key={name}
                    className={`link ${wall.height === h ? 'on' : ''}`}
                    onClick={() => wall.height !== h && onWalls([{ op: 'height', edge: wall.edge, height: h }])}
                  >
                    [ {name} ]
                  </button>
                ))}
              </>
            )}
            {canTexture && (
              <button className={`link ${sheet ? 'on' : ''}`} onClick={() => (setSheet((s) => !s), setAdding(false))}>
                [ texture ]
              </button>
            )}
            {selection === 'floor' && floorTile && onAddObject && (
              <button className={`link ${adding ? 'on' : ''}`} onClick={() => (setAdding((a) => !a), setSheet(false))}>
                [ + add object ]
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Something new on the tapped tile: a few words (imagined, slightly ghosted) or a photo of a
// thing you have (real, with a sticker edge; verified when taken now). The price is on the button.
function ObjectSheet({ wallet, onClose, onMake }: { wallet: number; onClose: () => void; onMake: (choice: ObjectChoice) => Promise<void> }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<InputPhoto | null>(null);
  const [sending, setSending] = useState(false);
  const short = ITEM_PRICE > wallet;
  const ready = !sending && !short && (!!photo || !!text.trim());

  async function make() {
    if (!ready) return;
    setSending(true);
    try {
      await onMake(photo ? { photo } : { prompt: text.trim() });
    } finally {
      setSending(false);
    }
  }

  // a starter goes on the tile at once, free
  async function place(key: string) {
    if (sending) return;
    setSending(true);
    try {
      await onMake({ starter: key });
    } finally {
      setSending(false);
    }
  }

  const choose = (list: FileList | null, camera: boolean) => {
    const file = list?.[0];
    if (file) setPhoto({ file, live: isLive(file, camera) });
  };

  return (
    <section className="texsheet objsheet">
      <div className="panel-head">
        <span>add an object here</span>
        <CloseX onClose={onClose} />
      </div>
      <div className="belt starters" aria-label="free objects">
        {STARTERS.map((s) => (
          <button key={s.key} className="belt-item starter" disabled={sending} onClick={() => void place(s.key)} aria-label={`${s.name}, free`}>
            <img src={s.picture} alt="" />
            <span className="starter-name">{s.name}</span>
          </button>
        ))}
      </div>
      <div className="row">
        <input
          placeholder="what is it: a leather suitcase, a floor lamp..."
          value={text}
          maxLength={PROMPT_MAX}
          onChange={(e) => setText(e.target.value)}
          aria-label="describe the object"
          disabled={sending || !!photo}
        />
      </div>
      <div className="row">
        <label className={`btn ${sending ? 'off' : ''}`}>
          [ take a photo now ]
          <input type="file" accept="image/*" capture="environment" hidden disabled={sending} onChange={(e) => (choose(e.target.files, true), (e.target.value = ''))} />
        </label>
        <label className={`btn ${sending ? 'off' : ''}`}>
          [ from library ]
          <input type="file" accept="image/*" hidden disabled={sending} onChange={(e) => (choose(e.target.files, false), (e.target.value = ''))} />
        </label>
      </div>
      <p className="empty">
        {photo ? (
          <>
            {photo.live ? 'taken now: it goes in real and verified. ' : 'from your library: it goes in imagined. only a photo taken now makes it real. '}
            <button className="link" onClick={() => setPhoto(null)}>
              [ drop photo ]
            </button>
          </>
        ) : (
          'words make it imagined. a photo of something you have makes it real.'
        )}
      </p>
      {short && <p className="error">not enough cubes. you have <Cubes n={wallet} /></p>}
      <div className="row">
        <button className="btn send" disabled={!ready} onClick={() => void make()}>
          {sending ? '[ ... ]' : <>[ make it · <Cubes n={ITEM_PRICE} /> ]</>}
        </button>
      </div>
    </section>
  );
}

function SurfaceSheet({
  target,
  isWall,
  allWalls,
  setAllWalls,
  wallet,
  busy,
  onClose,
  onPick,
}: {
  target: SurfaceTarget;
  isWall: boolean;
  allWalls: boolean;
  setAllWalls: (v: boolean) => void;
  wallet: number;
  busy: boolean;
  onClose: () => void;
  onPick: (choice: SurfaceChoice) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const short = SURFACE_COST > wallet;
  const off = busy || sending;

  async function pick(choice: SurfaceChoice) {
    setSending(true);
    try {
      await onPick(choice);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="texsheet">
      <div className="panel-head">
        <span>
          texture for{' '}
          {isWall ? (
            <>
              <button className={`link ${!allWalls ? 'on' : ''}`} onClick={() => setAllWalls(false)}>
                this wall
              </button>{' '}
              <button className={`link ${allWalls ? 'on' : ''}`} onClick={() => setAllWalls(true)}>
                all walls
              </button>
            </>
          ) : (
            'the floor'
          )}
        </span>
        <CloseX onClose={onClose} />
      </div>

      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.id} className="preset" disabled={off} onClick={() => void pick({ preset: p.id })} data-target={target}>
            <span className="swatch" style={p.id === 'plain' ? undefined : { backgroundImage: `url(/surfaces/thumbs/${p.id}.jpg)` }} />
            {p.label}
          </button>
        ))}
      </div>

      <div className="maker-step">or make one, <Cubes n={SURFACE_COST} /></div>
      {short && <p className="error">not enough cubes. you have <Cubes n={wallet} /></p>}
      <div className="row">
        <label className={`btn ${off || short ? 'off' : ''}`}>
          [ from a photo ]
          <input
            type="file"
            accept="image/*"
            hidden
            disabled={off || short}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void pick({ photo: file });
            }}
          />
        </label>
      </div>
      <div className="row">
        <input
          placeholder="describe it: old red brick, beach sand..."
          value={text}
          maxLength={PROMPT_MAX}
          onChange={(e) => setText(e.target.value)}
          aria-label="describe the texture"
          disabled={off}
        />
        <button className="btn send" disabled={off || short || !text.trim()} onClick={() => void pick({ prompt: text.trim() })}>
          [ make it ]
        </button>
      </div>
    </section>
  );
}
