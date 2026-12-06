import { useEffect, useRef, useState } from 'react';
import { RISK_TEXT } from '../../shared/receipt';
import type { ApiResult, ObjectOffer } from '../lib/data';
import { cube, fill, thud } from '../lib/sfx';

// The receipt overlay (brief 03a): after an input or a mission check-off, the cubes count up from
// zero, the level bar and cube count fill with them, and one line per mission shows. About 10 s,
// tap to dismiss. Spam is a thud and `...`. The crisis text stays until the player closes it.

export interface Reward {
  key: number;
  kind: 'reward' | 'spam' | 'risk';
  cubes: number;
  lines: string[];
  offer?: ObjectOffer; // 03f: add the thing in the photo to the player's space
}

const SHOW_MS = 10000;
const SPAM_MS = 1600;
const STEP_MS = 110;
const MAX_STEPS = 20;

export function rewardFrom(result: ApiResult, key: number): Reward {
  const receipt = result.receipt ?? [];
  if (receipt.some((l) => l.kind === 'risk')) return { key, kind: 'risk', cubes: 0, lines: [] };
  const lines: string[] = [];
  let inCommand = false;
  for (const l of receipt) {
    if (l.kind === 'head') inCommand = l.text === '[ command ]';
    else if (l.kind === 'mission' || l.kind === 'level' || (inCommand && l.kind === 'line')) lines.push(l.text);
  }
  const cubes = Math.max(0, result.cubes_awarded ?? 0);
  if (receipt[0]?.kind === 'spam' && !cubes && !lines.length) return { key, kind: 'spam', cubes: 0, lines: [] };
  return { key, kind: 'reward', cubes, lines, ...(result.offer ? { offer: result.offer } : {}) };
}

interface Props {
  reward: Reward;
  onTick: (n: number) => void; // add n to the shown cube count and level bar
  onClose: () => void;
  onOffer?: (offer: ObjectOffer) => Promise<string | null>; // null = started; else what went wrong
}

export function RewardOverlay({ reward, onTick, onClose, onOffer }: Props) {
  const [count, setCount] = useState(0);
  const [offer, setOffer] = useState<'idle' | 'sending' | 'done'>('idle');
  const [offerError, setOfferError] = useState('');
  const [counted, setCounted] = useState(false);
  const tick = useRef(onTick);
  tick.current = onTick;
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    setCount(0);
    setCounted(false);
    if (reward.kind === 'risk') return;
    if (reward.kind === 'spam') {
      thud();
      const t = setTimeout(() => close.current(), SPAM_MS);
      return () => clearTimeout(t);
    }
    const total = reward.cubes;
    const steps = Math.min(total, MAX_STEPS);
    let i = 0;
    let shown = 0;
    if (total > 0) fill(Math.max(0.6, (steps * STEP_MS) / 1000));
    const step = () => {
      if (i >= steps) {
        clearInterval(timer);
        setCounted(true);
        return;
      }
      const next = Math.round(((i + 1) * total) / steps);
      const n = next - shown;
      shown = next;
      cube(i);
      i += 1;
      setCount(shown);
      tick.current(n);
    };
    const timer = setInterval(step, STEP_MS);
    if (!steps) setCounted(true);
    const end = setTimeout(() => close.current(), SHOW_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [reward]);

  if (reward.kind === 'spam') {
    return (
      <div className="overlay spam" onClick={onClose} role="status">
        ...
      </div>
    );
  }

  if (reward.kind === 'risk') {
    return (
      <div className="overlay risk" role="alert">
        <p>{RISK_TEXT}</p>
        <button className="btn" onClick={onClose}>
          [ ok ]
        </button>
      </div>
    );
  }

  return (
    <div className="overlay" onClick={onClose} role="status" aria-label={`plus ${reward.cubes} cubes`}>
      <div className="overlay-cubes">+{count} 🧊</div>
      {counted &&
        reward.lines.map((line, i) => (
          <div key={i} className="overlay-line" style={{ animationDelay: `${i * 120}ms` }}>
            {line}
          </div>
        ))}
      {counted && reward.offer && onOffer && (
        <button
          className="btn overlay-offer"
          disabled={offer !== 'idle'}
          onClick={(e) => {
            e.stopPropagation(); // the button does not dismiss the overlay
            const o = reward.offer!;
            setOffer('sending');
            setOfferError('');
            void onOffer(o).then((err) => {
              setOffer(err ? 'idle' : 'done');
              setOfferError(err ?? '');
            });
          }}
        >
          {offer === 'done' ? '[ making it ]' : offer === 'sending' ? '[ ... ]' : `[ add to my space · ${reward.offer.cost} 🧊 ]`}
        </button>
      )}
      {offerError && <div className="overlay-line">{offerError}</div>}
    </div>
  );
}
