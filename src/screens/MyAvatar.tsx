import { useEffect, useRef, useState } from 'react';
import cubeRules from '../../config/cubes.json';
import { AvatarMaker } from '../components/AvatarMaker';
import { Cubes } from '../components/Cube';
import { CloseX, Sheet } from '../components/Sheet';
import {
  AVATAR_PRESETS,
  DEFAULT_SKIN,
  presetLevel,
  presetUrl,
  startOutfit,
  startUpgrade,
  UPGRADE,
  type Game,
  type OwnAvatar,
  type WalkRequest,
} from '../lib/data';
import { useSwipeDown } from '../lib/swipe';

// My Avatar (03d2, reworked in 03d3), opened by tapping the avatar. The name and level sit under
// the avatar's feet (Scene's plinth); this is the bottom block only: the skin belt with each
// skin's upgrade level, then [ new avatar ] and [ upgrade skin ]. Landscape: one panel on the
// right. The profile questions moved to the top of Memory.

const CHANGE_COST = cubeRules.costs.avatar_change;
const LEVEL_1_COST = cubeRules.costs.skin_level_1;
const OUTFIT_MAX = 160;
const MAX_PHOTOS = 3;

export type AvatarChoice = { avatar: OwnAvatar } | { preset: string };
type View = 'home' | 'new' | 'outfit' | 'upgrade';

interface Props {
  game: Game;
  start?: View; // try again after a discarded avatar opens the maker straight away
  working: boolean; // an avatar is being made (or a skin upgraded)
  onClose: () => void;
  onSwitch: (choice: AvatarChoice) => void;
  onStarted: (jobId: string) => void;
  walk: { live: boolean; request: WalkRequest | null; price: number; wallet: number } | null;
  onRequestWalk: () => Promise<void>;
}

const hoursLeft = (iso: string | null) => (iso ? Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : 72);
const levelText = (n: number) => (n >= UPGRADE.top_level ? 'lv max' : `lv ${n}`);

export function MyAvatar(props: Props) {
  const { game, working, onClose, onSwitch, onStarted } = props;
  const [view, setView] = useState<View>(props.start ?? 'home');
  const block = useRef<HTMLElement>(null);
  useSwipeDown(block, onClose);

  const home = () => setView('home');
  const activePreset = game.preset ?? (game.avatar ? null : AVATAR_PRESETS[0]);

  if (view === 'new') {
    return (
      <Sheet title="new avatar" className="myavatar-sub" onClose={home}>
        {working ? (
          <p className="empty">making one already...</p>
        ) : (
          <AvatarMaker free={game.avatarCount === 0} wallet={game.wallet} onStarted={(id) => (home(), onStarted(id))} onCancel={home} />
        )}
      </Sheet>
    );
  }
  if (view === 'outfit') {
    return (
      <Sheet title="new avatar" className="myavatar-sub" onClose={home}>
        {!game.avatar ? (
          <>
            <p className="empty">a new outfit starts from one of your own avatars. pick one in the belt, or make one from photos.</p>
            <button className="btn" onClick={() => setView('new')}>
              [ from photos ]
            </button>
          </>
        ) : working ? (
          <p className="empty">making one already...</p>
        ) : (
          <OutfitMaker avatar={game.avatar} wallet={game.wallet} onStarted={(id) => (home(), onStarted(id))} onCancel={home} />
        )}
      </Sheet>
    );
  }
  if (view === 'upgrade') {
    return (
      <Sheet title="upgrade skin" className="myavatar-sub" onClose={home}>
        <Upgrade game={game} working={working} walk={props.walk} onRequestWalk={props.onRequestWalk} onStarted={(id) => (home(), onStarted(id))} />
      </Sheet>
    );
  }

  return (
    <div className="myavatar">
      <section className="ma-bottom" ref={block}>
        <div className="ma-close">
          <CloseX onClose={onClose} />
        </div>
        <div className="belt" role="list">
          {game.avatars.map((a) => (
            <button
              key={a.id}
              role="listitem"
              className={`belt-item ${!game.preset && game.avatar?.id === a.id ? 'on' : ''}`}
              onClick={() => onSwitch({ avatar: a })}
              aria-label={`your avatar, ${levelText(a.level)}${a.verified ? ', verified' : ''}`}
            >
              <img src={a.url} alt="" />
              {a.verified && <span className="verified" title="verified: made from a photo taken in the moment" />}
              <span className="skin-level">{levelText(a.level)}</span>
            </button>
          ))}
          {AVATAR_PRESETS.map((file) => (
            <button
              key={file}
              role="listitem"
              className={`belt-item preset ${activePreset === file ? 'on' : ''}`}
              onClick={() => onSwitch({ preset: file })}
              aria-label={`preset avatar, ${levelText(presetLevel(file))}`}
            >
              <img src={presetUrl(file)} alt="" />
              <span className="skin-level">{levelText(presetLevel(file))}</span>
            </button>
          ))}
          <button className="belt-item plus-item" onClick={() => setView('new')} aria-label="new avatar from photos">
            [ + ]
          </button>
        </div>
        <div className="ma-actions">
          <button className="btn" onClick={() => setView('outfit')}>
            [ new avatar ]
          </button>
          <button className="btn" onClick={() => setView('upgrade')}>
            [ upgrade skin ]
          </button>
        </div>
      </section>
    </div>
  );
}

// Edit avatar: photos of the outfit, a few words, or both. A new belt entry; the old one stays.
function OutfitMaker({ avatar, wallet, onStarted, onCancel }: { avatar: { id: string; url: string }; wallet: number; onStarted: (jobId: string) => void; onCancel: () => void }) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const short = CHANGE_COST > wallet;
  const ready = (photos.length > 0 || !!text.trim()) && !short && !busy;

  useEffect(() => {
    const urls = photos.map((p) => URL.createObjectURL(p));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [photos]);

  async function go() {
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      const { job_id } = await startOutfit(avatar.id, photos, text.trim());
      onStarted(job_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
      setBusy(false);
    }
  }

  return (
    <div className="maker">
      <div className="outfit-base">
        <img src={avatar.url} alt="" />
        <span className="empty">same you, new clothes. this one stays in your belt.</span>
      </div>
      <div className="maker-step">1. photos of the outfit ({photos.length}/{MAX_PHOTOS})</div>
      <div className="thumbs">
        {previews.map((url, i) => (
          <button key={url} className="thumb" onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))} aria-label="remove photo">
            <img src={url} alt="" />
          </button>
        ))}
        {photos.length < MAX_PHOTOS && (
          <label className="btn">
            [ add photo ]
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                setPhotos((p) => [...p, ...files].slice(0, MAX_PHOTOS));
              }}
            />
          </label>
        )}
      </div>
      <div className="maker-step">2. or a few words</div>
      <input placeholder="black puffer, grey cargos" value={text} maxLength={OUTFIT_MAX} onChange={(e) => setText(e.target.value)} aria-label="describe the outfit" disabled={busy} />
      <div className="maker-step">3. costs <Cubes n={CHANGE_COST} /></div>
      {short && <p className="error">not enough cubes. you have <Cubes n={wallet} /></p>}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="btn" onClick={onCancel} disabled={busy}>
          [ cancel ]
        </button>
        <button className="btn send" onClick={() => void go()} disabled={!ready}>
          {busy ? '[ ... ]' : <>[ change outfit, <Cubes n={CHANGE_COST} /> ]</>}
        </button>
      </div>
    </div>
  );
}

// Upgrade skin (03d3): the levels of the active skin. Level 1 is the back view (4 directions),
// level 2 side views (locked for now), level 3 the hand-made walk (the 03d request, moved here).
function Upgrade({
  game,
  working,
  walk,
  onRequestWalk,
  onStarted,
}: {
  game: Game;
  working: boolean;
  walk: Props['walk'];
  onRequestWalk: () => Promise<void>;
  onStarted: (jobId: string) => void;
}) {
  const [ask, setAsk] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [back, setBack] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');
  const own = game.avatar ? game.avatars.find((a) => a.id === game.avatar!.id) : null;
  const isDefault = !game.avatar && (game.preset ?? DEFAULT_SKIN.file) === DEFAULT_SKIN.file;
  const level = own ? own.level : isDefault ? UPGRADE.top_level : 0;
  const backOn = UPGRADE.back.enabled;

  const buyWalk = async () => {
    setAsk('busy');
    setError('');
    try {
      await onRequestWalk();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setAsk('idle');
    }
  };
  const buyBack = async () => {
    if (!game.avatar) return;
    setBack('busy');
    setError('');
    try {
      onStarted((await startUpgrade(game.avatar.id, 1)).job_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
      setBack('idle');
    }
  };

  const confirm = (price: number, yes: () => void, no: () => void) => (
    <span>
      <Cubes n={price} />?{' '}
      <button className="btn" onClick={yes}>
        [ yes ]
      </button>
      <button className="btn" onClick={no}>
        [ no ]
      </button>
    </span>
  );

  // level 1, the back view
  let backState: React.ReactNode;
  if (isDefault) backState = <span className="empty">included</span>;
  else if (!game.avatar) backState = <span className="empty">for your own avatar</span>;
  else if (game.back) backState = <span className="empty">done</span>;
  else if (!backOn) backState = <span className="empty">not open yet</span>;
  else if (working) backState = <span className="empty">making...</span>;
  else if (back === 'confirm') backState = confirm(LEVEL_1_COST, () => void buyBack(), () => setBack('idle'));
  else
    backState = (
      <button className="btn" disabled={back === 'busy' || game.wallet < LEVEL_1_COST} onClick={() => setBack('confirm')}>
        {back === 'busy' ? '[ ... ]' : <>[ <Cubes n={LEVEL_1_COST} /> ]</>}
      </button>
    );

  // the walk (a later level): made by hand within 72 h
  let walkState: React.ReactNode;
  if (isDefault) walkState = <span className="empty">included</span>;
  else if (!game.avatar || !walk) walkState = <span className="empty">for your own avatar</span>;
  else if (walk.live) walkState = <span className="empty">done</span>;
  else if (walk.request?.status === 'requested') walkState = <span className="empty">ready within {hoursLeft(walk.request.due_at)} h</span>;
  else if (walk.request?.status === 'refunded') walkState = <span className="empty">refunded, still on its way</span>;
  else if (ask === 'confirm') walkState = confirm(walk.price, () => void buyWalk(), () => setAsk('idle'));
  else
    walkState = (
      <button className="btn" disabled={ask === 'busy' || walk.wallet < walk.price} onClick={() => setAsk('confirm')}>
        {ask === 'busy' ? '[ ... ]' : <>[ <Cubes n={walk.price} /> ]</>}
      </button>
    );

  const states: Record<number, React.ReactNode> = { 1: backState, 3: walkState };
  return (
    <div className="enhance levels">
      <p className="empty">this skin · {levelText(level)}</p>
      {UPGRADE.levels.map((l) => (
        <div key={l.level} className={`pop-row ${'locked' in l && l.locked ? 'locked' : ''}`}>
          <span>
            {l.level}. {l.name} <span className="when">{l.adds}</span>
          </span>
          {'locked' in l && l.locked ? <span className="empty">locked</span> : states[l.level]}
        </div>
      ))}
      {!walk?.live && game.avatar && <p className="when">the walk is made by hand, ready within 72 h or your cubes come back.</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
