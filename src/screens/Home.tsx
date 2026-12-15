import { useEffect, useRef, useState } from 'react';
import nudgeConfig from '../../config/nudges.json';
import { isLive, sendDump, type ApiResult, type InputPhoto } from '../lib/data';

const NUDGE_MS = 4000;
const FADE_MS = 400;

function shuffled(list: string[]): string[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The input panel (brief 03a): text box, [ mic ], [ pic ] and send. No header, no receipt inside:
// the receipt overlay plays on the home screen. 03y3: the panel stays open after a send and the
// AI's short response sits where the questions were, in the same style, until the next input or
// until the panel closes. The full response stays in Input History.
interface Props {
  open: boolean;
  onClose: () => void;
  onSent: (result: ApiResult) => void;
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

const SpeechRecognitionCtor = (
  typeof window === 'undefined'
    ? undefined
    : ((window as never)['SpeechRecognition'] ?? (window as never)['webkitSpeechRecognition'])
) as (new () => Recognition) | undefined;

// An unsent dump survives a reload or an expired session.
const DRAFT_KEY = 'ssx-v0-draft';

export function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Home({ open, onClose, onSent }: Props) {
  const [text, setText] = useState(readDraft);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [nudges] = useState(() => shuffled(nudgeConfig.nudges));
  const [nudge, setNudge] = useState(0);
  const [faded, setFaded] = useState(false);
  const [photo, setPhoto] = useState<InputPhoto | null>(null);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState('');
  const [answer, setAnswer] = useState('');
  const spoke = useRef(false);
  const recognition = useRef<Recognition | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => recognition.current?.stop(), []);

  useEffect(() => {
    if (!photo) return setPreview('');
    const url = URL.createObjectURL(photo.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function choosePhoto(list: FileList | null, camera: boolean) {
    const file = list?.[0];
    if (!file) return;
    setPhoto({ file, live: isLive(file, camera) });
    setPicking(false);
  }

  useEffect(() => {
    if (!open) {
      setAnswer('');
      return recognition.current?.stop();
    }
    const t = setTimeout(() => box.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  // Rotate the questions whenever the box is open and empty, focused or not (03y3: opening the
  // panel focuses the field, so "not focused" meant they never moved). A response holds the spot.
  const rotating = open && !text && !answer && nudges.length > 1;
  useEffect(() => {
    if (!rotating) return;
    let swap: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      setFaded(true);
      swap = setTimeout(() => {
        setNudge((n) => (n + 1) % nudges.length);
        setFaded(false);
      }, FADE_MS);
    }, NUDGE_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(swap);
      setFaded(false);
    };
  }, [rotating, nudges.length]);

  useEffect(() => {
    try {
      if (text) localStorage.setItem(DRAFT_KEY, text);
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // storage can be unavailable in private windows: the draft just will not persist
    }
  }, [text]);

  function toggleMic() {
    if (!SpeechRecognitionCtor) return;
    if (listening) return recognition.current?.stop();
    const rec = new SpeechRecognitionCtor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      let heard = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) heard += e.results[i][0].transcript;
      }
      if (heard.trim()) {
        spoke.current = true;
        setText((t) => (t ? `${t.trimEnd()} ${heard.trim()}` : heard.trim()));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognition.current = rec;
    rec.start();
    setListening(true);
  }

  async function send() {
    const dump = text.trim();
    if (!dump || sending) return;
    recognition.current?.stop();
    setSending(true);
    setError('');
    setAnswer('');
    try {
      const result = await sendDump(dump, spoke.current ? 'voice' : 'text', photo);
      setText('');
      setPhoto(null);
      spoke.current = false;
      setAnswer(result.response ?? '');
      onSent(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setSending(false);
    }
  }

  if (!open) return null;

  return (
    <section className="panel open">
      <div className="panel-head">
        <button className="link close" data-sfx="close" onClick={onClose} aria-label="close">
          [ x ]
        </button>
      </div>
      <div className="field">
        <textarea
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="input"
          rows={5}
          maxLength={20000}
          disabled={sending}
        />
        {!text && answer && (
          <span className="nudge answer" aria-live="polite">
            {answer}
          </span>
        )}
        {!text && !answer && nudges.length > 0 && (
          <span className={`nudge ${faded ? 'faded' : ''}`} aria-hidden="true">
            {nudges[nudge]}
          </span>
        )}
      </div>
      <div className="row">
        {SpeechRecognitionCtor && (
          <button className="btn" onClick={toggleMic} disabled={sending}>
            {listening ? '[ stop ]' : '[ mic ]'}
          </button>
        )}
        <button className={`btn ${picking ? 'on' : ''}`} onClick={() => setPicking((p) => !p)} disabled={sending}>
          [ pic ]
        </button>
        <button className="btn send" onClick={() => void send()} disabled={sending || !text.trim()}>
          {sending ? '[ ... ]' : '[ send ]'}
        </button>
      </div>
      {picking && (
        <div className="row">
          <label className="btn">
            [ take one now ]
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => (choosePhoto(e.target.files, true), (e.target.value = ''))} />
          </label>
          <label className="btn">
            [ from library ]
            <input type="file" accept="image/*" hidden onChange={(e) => (choosePhoto(e.target.files, false), (e.target.value = ''))} />
          </label>
        </div>
      )}
      {photo && (
        <div className="row input-photo">
          <button className="thumb" onClick={() => setPhoto(null)} aria-label="remove photo">
            {preview && <img src={preview} alt="" />}
          </button>
          <span className="empty">{photo.live ? 'taken now. say what it is.' : 'from your library. say what it is.'}</span>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
