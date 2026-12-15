import type { Tile } from '../../shared/walk';

// Shared by the gestures and everything drawn in the room (brief 03p).

// What the finger is on, shown the moment it touches (the action itself fires on release).
export type PressTarget = { kind: 'tile'; tiles: Tile[] } | { kind: 'avatar' } | { kind: 'object'; id: string; tiles: Tile[] };

const FADE_MS = 180;
export const press = { target: null as PressTarget | null, released: 0 };

export function pressDown(target: PressTarget | null, now = performance.now()) {
  press.target = target;
  press.released = 0;
  wake(now);
}

// A tap lets the mark fade; a drag or a hold drops it at once.
export function pressUp(fade: boolean, now = performance.now()) {
  if (!press.target) return;
  if (fade) press.released = now;
  else press.target = null;
}

// 1 while the finger is down, fading to 0 just after it lifts.
export function pressLevel(now: number): number {
  if (!press.target) return 0;
  if (!press.released) return 1;
  const k = 1 - (now - press.released) / FADE_MS;
  if (k > 0) return k;
  press.target = null;
  return 0;
}

export const pressedObject = (id: string, now: number) => (press.target?.kind === 'object' && press.target.id === id ? pressLevel(now) : 0);
export const pressedAvatar = (now: number) => (press.target?.kind === 'avatar' ? pressLevel(now) : 0);

// Decorative pulses (the clickable glow, the focused outline) run while the room is awake: a few
// seconds after the last touch, walk or change. Then they ease to rest and the canvas stops
// drawing: standing still draws nothing but the idle sheet's own frames.
export const AWAKE_MS = 6000;
let awakeUntil = 0;
export function wake(now = performance.now()) {
  awakeUntil = Math.max(awakeUntil, now + AWAKE_MS);
}
export const isAwake = (now: number) => now < awakeUntil;

const PULSE_FOLLOW = 8; // per second: how closely the shown value follows the pulse
const REST = 0.5;

// One step of a 0..1 pulse with the given period: it follows the wave while awake and eases to its
// middle once asleep. `moving` = it still needs frames.
export function pulseStep(current: number, now: number, periodS: number, delta: number): { value: number; moving: boolean } {
  const awake = isAwake(now);
  const target = awake ? 0.5 - 0.5 * Math.cos((now / 1000 / periodS) * Math.PI * 2) : REST;
  const value = current + (target - current) * (1 - Math.exp(-PULSE_FOLLOW * Math.min(delta, 0.1)));
  if (!awake && Math.abs(target - value) < 2e-3) return { value: target, moving: false };
  return { value, moving: true };
}
