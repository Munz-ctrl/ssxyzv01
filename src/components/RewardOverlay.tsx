import { useEffect, useRef, useState } from 'react';
import { RISK_TEXT } from '../../shared/receipt';
import type { ApiResult, ObjectOffer } from '../lib/data';
import { cube, fill, thud } from '../lib/sfx';
import { Cube, Cubes } from './Cube';

// The receipt overlay (brief 03a): after an input or a mission check-off, the cubes count up from
// zero, the level bar and cube count fill with them, and one line per mission shows. About 10 s,
// tap to dismiss. Spam is a thud and `...`. The crisis text stays until the player closes it.

export interface Reward {
  key: number;
  kind: 'reward' | 'spam' | 'risk';
  cubes: number;
  lines: string[];
  offer?: ObjectOffer; // 03f: add the thing in the photo to the player's space
  pending?: boolean; // 03p: predicted, the server's answer is on its way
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
    // 03y3: notes too (a box dropped, saved but not read)
    else if (l.kind === 'mission' || l.kind === 'level' || l.kind === 'note' || (inCommand && l.kind === 'line')) lines.push(l.text);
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
  // 03p: a mission check starts counting the predicted cubes at once (pending); the server's
  // answer comes in with the same key and the count carries on to its total, never restarting
  const target = useRef(reward);
  target.current = reward;

  useEffect(() => {
    setCount(0);
    setCounted(false);
    if (reward.kind === 'risk') return;
    if (reward.kind === 'spam') {
      thud();
      const t = setTimeout(() => close.current(), SPAM_MS);
      return () => clearTimeout(t);
    }
    const first = reward.cubes;
    let i = 0;
    let shown = 0;
    if (first > 0) fill(Math.max(0.6, (Math.min(first, MAX_STEPS) * STEP_MS) / 1000));
    const step = () => {
      const { cubes: total, pending } = target.current;
      if (shown === total) {
        if (pending) return; // the lines wait for the server
        clearInterval(timer);
        setCounted(true);
        return;
      }
      // the same pace as before: at most MAX_STEPS steps for the whole total
      const size = total / Math.min(Math.max(total, 1), MAX_STEPS);
      const next = total < shown ? total : Math.min(total, Math.round(shown + size));
      const n = next - shown;
      shown = next;
      if (n > 0) cube(i++);
      setCount(shown);
      tick.current(n);
    };
    const timer = setInterval(step, STEP_MS);
    const end = setTimeout(() => close.current(), SHOW_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [reward.key, reward.kind]); // eslint-disable-line react-hooks/exhaustive-deps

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
      <div className="overlay-cubes">+{count} <Cube label="cubes" /></div>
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
          {offer === 'done' ? '[ making it ]' : offer === 'sending' ? '[ ... ]' : <>[ add to my space · <Cubes n={reward.offer.cost} /> ]</>}
        </button>
      )}
      {offerError && <div className="overlay-line">{offerError}</div>}
    </div>
  );
}
