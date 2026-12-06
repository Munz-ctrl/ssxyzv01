import { useState } from 'react';
import { heightLabel } from '../../shared/height';
import { gpsOn, setGps, type ActiveAvatar, type WalkRequest } from '../lib/data';
import { setSoundOn, soundOn } from '../lib/sfx';

// The two square buttons under the corner text: `?` help and the gear for settings. Both are
// placeholders for now. Settings also keeps what used to live in the vault: the avatar row
// (until 03d builds My Avatar), location (03b: live GPS sent with each input), sound, and sign out.

export type Corner = 'help' | 'settings';

interface Props {
  open: Corner | null;
  onOpen: (c: Corner | null) => void;
  avatar: ActiveAvatar | null;
  avatarWorking: boolean;
  onMakeAvatar: () => void;
  // temporary (03d): the walk animation request lives here until My Avatar > Enhance (03d2)
  walk: { live: boolean; request: WalkRequest | null; price: number; wallet: number } | null;
  onRequestWalk: () => Promise<void>;
  signOut: () => void;
}

function Gear() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6.9 0h2.2l.4 2.1c.5.2 1 .4 1.4.8l2-.8 1.1 1.9-1.6 1.4c.1.5.1 1.1 0 1.6l1.6 1.4-1.1 1.9-2-.8c-.4.4-.9.6-1.4.8L9.1 12H6.9l-.4-2.1c-.5-.2-1-.4-1.4-.8l-2 .8L2 8l1.6-1.4c-.1-.5-.1-1.1 0-1.6L2 3.6 3.1 1.7l2 .8c.4-.4.9-.6 1.4-.8L6.9 0zM8 4a2 2 0 100 4 2 2 0 000-4z"
        transform="translate(0 2)"
      />
    </svg>
  );
}

const hoursLeft = (iso: string | null) => (iso ? Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : 72);

export function CornerMenu({ open, onOpen, avatar, avatarWorking, onMakeAvatar, walk, onRequestWalk, signOut }: Props) {
  const [sound, setSound] = useState(soundOn);
  const [walkAsk, setWalkAsk] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [walkError, setWalkError] = useState('');

  const buyWalk = async () => {
    setWalkAsk('busy');
    setWalkError('');
    try {
      await onRequestWalk();
    } catch (err) {
      setWalkError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setWalkAsk('idle');
    }
  };

  const walkRow = () => {
    if (!walk || !avatar) return null;
    let state: React.ReactNode;
    if (walk.live) state = <span className="empty">yours</span>;
    else if (walk.request?.status === 'requested') state = <span className="empty">ready within {hoursLeft(walk.request.due_at)} h</span>;
    else if (walk.request?.status === 'refunded') state = <span className="empty">refunded, still on its way</span>;
    else if (walkAsk === 'confirm')
      state = (
        <span>
          hold {walk.price} 🧊?{' '}
          <button className="btn" onClick={() => void buyWalk()}>
            [ yes ]
          </button>
          <button className="btn" onClick={() => setWalkAsk('idle')}>
            [ no ]
          </button>
        </span>
      );
    else
      state = (
        <button className="btn" disabled={walkAsk === 'busy' || walk.wallet < walk.price} onClick={() => setWalkAsk('confirm')}>
          {walkAsk === 'busy' ? '[ ... ]' : `[ ${walk.price} 🧊 ]`}
        </button>
      );
    return (
      <div className="pop-row">
        <span>walk animation </span>
        {state}
        {walkError && <span className="error"> {walkError}</span>}
      </div>
    );
  };
  const [leaving, setLeaving] = useState(false);
  const [gps, setGpsState] = useState<'on' | 'off' | 'asking' | 'blocked'>(gpsOn() ? 'on' : 'off');

  const toggleGps = async () => {
    if (gps === 'asking') return;
    if (gps === 'on') {
      await setGps(false);
      return setGpsState('off');
    }
    setGpsState('asking');
    setGpsState((await setGps(true)) ? 'on' : 'blocked');
  };

  const toggle = (c: Corner) => {
    setLeaving(false);
    onOpen(open === c ? null : c);
  };

  return (
    <>
      <div className="corner-icons">
        <button className={`icon ${open === 'help' ? 'on' : ''}`} onClick={() => toggle('help')} aria-label="help">
          ?
        </button>
        <button className={`icon ${open === 'settings' ? 'on' : ''}`} onClick={() => toggle('settings')} aria-label="settings">
          <Gear />
        </button>
      </div>

      {open === 'help' && (
        <div className="popover">
          <div className="pop-head">
            <span>help</span>
            <button className="link" onClick={() => onOpen(null)}>
              [ x ]
            </button>
          </div>
          <p className="empty">coming soon</p>
        </div>
      )}

      {open === 'settings' && (
        <div className="popover">
          <div className="pop-head">
            <span>settings</span>
            <button className="link" onClick={() => onOpen(null)}>
              [ x ]
            </button>
          </div>
          <p className="empty">coming soon</p>
          <div className="pop-row">
            <span>
              avatar{' '}
              <span className="empty">
                {avatarWorking ? 'making yours...' : avatar ? `yours, ${heightLabel(avatar.heightM)}` : 'placeholder'}
              </span>
            </span>
            {!avatarWorking && (
              <button className="btn" onClick={onMakeAvatar}>
                [ make my avatar ]
              </button>
            )}
          </div>
          {walkRow()}
          <div className="pop-row">
            <button className="link" onClick={toggleGps}>
              location: {gps === 'asking' ? 'asking...' : gps === 'on' ? 'on' : 'off'}
            </button>
            {gps === 'blocked' && <span className="empty"> not allowed by the browser</span>}
          </div>
          <div className="pop-row">
            <button
              className="link"
              onClick={() => {
                setSoundOn(!sound);
                setSound(!sound);
              }}
            >
              sound: {sound ? 'on' : 'off'}
            </button>
          </div>
          <div className="pop-row">
            {leaving ? (
              <span>
                sign out on this device?{' '}
                <button className="btn" onClick={signOut}>
                  [ yes ]
                </button>
                <button className="btn" onClick={() => setLeaving(false)}>
                  [ no ]
                </button>
              </span>
            ) : (
              <button className="link" onClick={() => setLeaving(true)}>
                out
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
