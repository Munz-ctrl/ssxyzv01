import { useEffect, useRef, useState } from 'react';
import cubeRules from '../../config/cubes.json';
import profileConfig from '../../config/profile_questions.json';
import { AvatarMaker } from '../components/AvatarMaker';
import { CloseX, Sheet } from '../components/Sheet';
import {
  answerProfile,
  AVATAR_PRESETS,
  presetUrl,
  startOutfit,
  type ApiResult,
  type Game,
  type OwnAvatar,
  type WalkRequest,
} from '../lib/data';
import { useSwipeDown } from '../lib/swipe';
import { Cubes } from '../components/Cube';

// My Avatar (brief 03d2), opened by tapping the avatar. Portrait: the title, profile bar and belt
// at the top, the three buttons at the bottom, the zoomed avatar visible in the room between them.
// Landscape: one panel on the right. New players get the profile questions open until they are done.

const QUESTIONS = profileConfig.questions;
const PROFILE_CUBES = cubeRules.profile_question;
const CHANGE_COST = cubeRules.costs.avatar_change;
const OUTFIT_MAX = 160;
const MAX_PHOTOS = 3;

export type AvatarChoice = { avatar: OwnAvatar } | { preset: string };
type View = 'home' | 'new' | 'outfit' | 'enhance' | 'skills';

interface Props {
  game: Game;
  start?: View; // try again after a discarded avatar opens the maker straight away
  working: boolean; // an avatar is being made
  onClose: () => void;
  onDone: (result: ApiResult) => void; // plays the receipt overlay
  onSwitch: (choice: AvatarChoice) => void;
  onStarted: (jobId: string) => void;
  walk: { live: boolean; request: WalkRequest | null; price: number; wallet: number } | null;
  onRequestWalk: () => Promise<void>;
}

const hoursLeft = (iso: string | null) => (iso ? Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : 72);

export function MyAvatar(props: Props) {
  const { game, working, onClose, onSwitch, onStarted } = props;
  const [view, setView] = useState<View>(props.start ?? 'home');
  const answered = new Set(game.profileAnswered);
  const done = QUESTIONS.filter((q) => answered.has(q.id)).length;
  // new players: the next unanswered question shows under the belt until all are done; the bar
  // opens the full list (to edit answers later). One question keeps the zoomed avatar in view.
  const [allQuestions, setAllQuestions] = useState(false);
  const next = QUESTIONS.find((q) => !answered.has(q.id));
  const top = useRef<HTMLElement>(null);
  useSwipeDown(top, onClose);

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
      <Sheet title="edit avatar" className="myavatar-sub" onClose={home}>
        {!game.avatar ? (
          <p className="empty">pick one of your own avatars first, or make one with [ + ].</p>
        ) : working ? (
          <p className="empty">making one already...</p>
        ) : (
          <OutfitMaker avatar={game.avatar} wallet={game.wallet} onStarted={(id) => (home(), onStarted(id))} onCancel={home} />
        )}
      </Sheet>
    );
  }
  if (view === 'enhance') {
    return (
      <Sheet title="enhance" className="myavatar-sub" onClose={home}>
        <Enhance game={game} walk={props.walk} onRequestWalk={props.onRequestWalk} />
      </Sheet>
    );
  }
  if (view === 'skills') {
    return (
      <Sheet title="skills & stats" className="myavatar-sub" onClose={home}>
        <p className="empty">coming soon</p>
      </Sheet>
    );
  }

  return (
    <div className="myavatar">
      <section className="ma-top" ref={top}>
        <div className="card-head sheet-head">
          <h2>my avatar</h2>
          <CloseX onClose={onClose} />
        </div>
        <button className="ma-bar" onClick={() => setAllQuestions((o) => !o)} aria-expanded={allQuestions} aria-label="profile completion">
          <span className="progress">
            <span className="fill" style={{ width: `${(done / QUESTIONS.length) * 100}%` }} />
          </span>
          <span className="ma-percent">{Math.round((done / QUESTIONS.length) * 100)}%</span>
        </button>

        <div className="belt" role="list">
          {game.avatars.map((a) => (
            <button
              key={a.id}
              role="listitem"
              className={`belt-item ${!game.preset && game.avatar?.id === a.id ? 'on' : ''}`}
              onClick={() => onSwitch({ avatar: a })}
              aria-label={a.verified ? 'your avatar, verified' : 'your avatar'}
            >
              <img src={a.url} alt="" />
              {a.verified && <span className="verified" title="verified: made from a photo taken in the moment" />}
            </button>
          ))}
          {AVATAR_PRESETS.map((file) => (
            <button key={file} role="listitem" className={`belt-item preset ${activePreset === file ? 'on' : ''}`} onClick={() => onSwitch({ preset: file })} aria-label="preset avatar">
              <img src={presetUrl(file)} alt="" />
            </button>
          ))}
          <button className="belt-item plus-item" onClick={() => setView('new')} aria-label="new avatar">
            [ + ]
          </button>
        </div>

        {allQuestions ? (
          <Questions game={game} answered={answered} onDone={props.onDone} />
        ) : (
          next && <Questions game={game} answered={answered} onDone={props.onDone} only={next.id} />
        )}
      </section>

      <section className="ma-bottom">
        <button className="btn" onClick={() => setView('outfit')}>
          [ edit avatar ]
        </button>
        <button className="btn" onClick={() => setView('enhance')}>
          [ enhance ]
        </button>
        <button className="btn" onClick={() => setView('skills')}>
          [ skills & stats ]
        </button>
      </section>
    </div>
  );
}

// The profile questions: answer one, it goes to memory, +50 once.
function Questions({ game, answered, onDone, only }: { game: Game; answered: Set<string>; onDone: (r: ApiResult) => void; only?: string }) {
  const bodyOf = (id: string) => game.memory.find((m) => m.id === game.profileAnswers[id])?.body ?? '';
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(QUESTIONS.map((q) => [q.id, bodyOf(q.id)])));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function save(id: string) {
    const text = (drafts[id] ?? '').trim();
    if (!text || busy) return;
    setBusy(id);
    setError('');
    try {
      onDone(await answerProfile(id, text));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="questions">
      {QUESTIONS.filter((q) => !only || q.id === only).map((q) => {
        const paid = answered.has(q.id);
        const saved = bodyOf(q.id);
        const changed = (drafts[q.id] ?? '').trim() !== saved.trim();
        return (
          <form
            key={q.id}
            className={`question ${paid ? 'answered' : ''}`}
            onSubmit={(e) => {
              e.preventDefault();
              void save(q.id);
            }}
          >
            <label>
              <span className="q-text">
                {q.question} <span className="reward">{paid ? 'answered' : <Cubes n={`+${PROFILE_CUBES}`} />}</span>
              </span>
              <input value={drafts[q.id] ?? ''} maxLength={400} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))} disabled={busy === q.id} />
            </label>
            {(changed || !paid) && (
              <button className="btn" data-sfx="none" disabled={!!busy || !(drafts[q.id] ?? '').trim() || !changed}>
                {busy === q.id ? '[ ... ]' : '[ save ]'}
              </button>
            )}
          </form>
        );
      })}
      {error && <p className="error">{error}</p>}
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

// Enhance: animations for the active avatar. The walk request moved here from settings (03d).
function Enhance({ game, walk, onRequestWalk }: { game: Game; walk: Props['walk']; onRequestWalk: () => Promise<void> }) {
  const [ask, setAsk] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');
  const has = (['idle', 'walk'] as const).filter((k) => game.sheets[k]);

  const buy = async () => {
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

  let walkState: React.ReactNode;
  if (!game.avatar || !walk) walkState = <span className="empty">for your own avatar</span>;
  else if (walk.live) walkState = <span className="empty">ready</span>;
  else if (walk.request?.status === 'requested') walkState = <span className="empty">ready within {hoursLeft(walk.request.due_at)} h</span>;
  else if (walk.request?.status === 'refunded') walkState = <span className="empty">refunded, still on its way</span>;
  else if (ask === 'confirm')
    walkState = (
      <span>
        hold <Cubes n={walk.price} />?{' '}
        <button className="btn" onClick={() => void buy()}>
          [ yes ]
        </button>
        <button className="btn" onClick={() => setAsk('idle')}>
          [ no ]
        </button>
      </span>
    );
  else
    walkState = (
      <button className="btn" disabled={ask === 'busy' || walk.wallet < walk.price} onClick={() => setAsk('confirm')}>
        {ask === 'busy' ? '[ ... ]' : <>[ <Cubes n={walk.price} /> ]</>}
      </button>
    );

  return (
    <div className="enhance">
      <p className="empty">{game.avatar ? `yours: ${has.length ? has.join(', ') : 'still image'}` : 'presets stay still images.'}</p>
      <div className="pop-row">
        <span>walk</span>
        {walkState}
      </div>
      {!walk?.live && game.avatar && <p className="when">made by hand, ready within 72 h or your cubes come back.</p>}
      {error && <p className="error">{error}</p>}
      <div className="pop-row">
        <span>on the phone</span>
        <span className="empty">coming soon</span>
      </div>
      <div className="pop-row">
        <span>custom pose</span>
        <span className="empty">coming soon</span>
      </div>
    </div>
  );
}
