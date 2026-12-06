import { useState } from 'react';
import { gpsOn, setGps } from '../lib/data';
import { setSoundOn, soundOn } from '../lib/sfx';
import { CloseX } from './Sheet';

// The two square buttons under the corner text: `?` help and the gear for settings. Both are
// placeholders for now. Settings: location (03b: live GPS sent with each input), sound, and sign
// out. The avatar and walk rows moved to My Avatar (03d2).

export type Corner = 'help' | 'settings';

interface Props {
  open: Corner | null;
  onOpen: (c: Corner | null) => void;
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

export function CornerMenu({ open, onOpen, signOut }: Props) {
  const [sound, setSound] = useState(soundOn);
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
            <CloseX onClose={() => onOpen(null)} />
          </div>
          <p className="empty">coming soon</p>
        </div>
      )}

      {open === 'settings' && (
        <div className="popover">
          <div className="pop-head">
            <span>settings</span>
            <CloseX onClose={() => onOpen(null)} />
          </div>
          <p className="empty">coming soon</p>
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
