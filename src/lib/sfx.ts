// Sound effects, synthesized with the Web Audio API. No audio files.
// Every sound is short on purpose. If one feels long, cut it.

const KEY = 'ssx-v0-sound';

let ctx: AudioContext | null = null;
let on: boolean | null = null;

export function soundOn(): boolean {
  if (on === null) {
    try {
      on = localStorage.getItem(KEY) !== 'off';
    } catch {
      on = true;
    }
  }
  return on;
}

export function setSoundOn(next: boolean) {
  on = next;
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off');
  } catch {
    // storage can be unavailable: the choice just lasts until reload
  }
}

// The context is created on the first touch anywhere (the room canvas too, brief 03y), because
// iOS needs a user gesture; a context the system suspended (app switch, call) resumes on the next one.
// 03p: that first touch also plays one silent sample and makes the noise buffers, so the first real
// sound (on the release, a moment later) starts at once instead of waiting for the audio to wake.
export function unlock() {
  try {
    const fresh = !ctx;
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
    if (fresh) {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start();
      noiseBuffer(ctx, 'fill', FILL_MAX_S);
      noiseBuffer(ctx, 'glitch', 0.18);
    }
  } catch {
    ctx = null;
  }
}

// Noise is made once per kind and kept (03p): no buffer is built while a sound should be playing.
const FILL_MAX_S = 2.4; // the longest receipt count-up (20 steps of 110 ms) and a little
const noise = new Map<string, AudioBuffer>();
function noiseBuffer(c: AudioContext, kind: 'fill' | 'glitch', seconds: number): AudioBuffer {
  const key = `${kind}:${seconds}`;
  let buffer = noise.get(key);
  if (buffer && buffer.sampleRate === c.sampleRate) return buffer;
  buffer = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate);
  const data = buffer.getChannelData(0);
  if (kind === 'fill') {
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } else {
    // bursts of noise held in steps, like a signal dropping out
    let v = 0;
    for (let i = 0; i < data.length; i++) {
      if (i % 220 === 0) v = Math.random() < 0.55 ? Math.random() * 2 - 1 : 0;
      data[i] = v;
    }
  }
  noise.set(key, buffer);
  return buffer;
}

function audio(): AudioContext | null {
  if (!soundOn() || !ctx || ctx.state === 'closed') return null;
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  return ctx;
}

function tone(c: AudioContext, o: { from: number; to?: number; at?: number; seconds: number; volume: number; type: OscillatorType }) {
  const t = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.from, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.seconds);
  gain.gain.setValueAtTime(o.volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + o.seconds);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + o.seconds + 0.01);
}

// A very short, soft tick.
export function tap() {
  const c = audio();
  if (c) tone(c, { from: 1400, to: 900, seconds: 0.024, volume: 0.05, type: 'sine' });
}

// Major pentatonic, one step up per cube line, wrapping into the next octave.
const STEPS = [0, 2, 4, 7, 9];

// A short bright chime. i = 0 is the first cube line of a receipt.
export function cube(i: number) {
  const c = audio();
  if (!c) return;
  const n = Math.min(Math.max(0, i), 14);
  const semitones = STEPS[n % STEPS.length] + 12 * Math.floor(n / STEPS.length);
  const f = 660 * Math.pow(2, semitones / 12);
  tone(c, { from: f, seconds: 0.22, volume: 0.12, type: 'sine' });
  tone(c, { from: f * 2, seconds: 0.12, volume: 0.03, type: 'sine' });
}

// A soft rising whoosh: filtered noise sweeping up while the level bar fills.
export function fill(seconds = 0.6) {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 'fill', Math.max(FILL_MAX_S, seconds)); // it stops with its gain
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 3;
  filter.frequency.setValueAtTime(250, t);
  filter.frequency.exponentialRampToValueAtTime(2400, t + seconds);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.07, t + seconds * 0.8);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  src.connect(filter).connect(gain).connect(c.destination);
  src.start(t);
  src.stop(t + seconds + 0.02);
}

// A short three note sting.
export function levelUp() {
  const c = audio();
  if (!c) return;
  [0, 7, 12].forEach((semi, i) => {
    const f = 523 * Math.pow(2, semi / 12);
    tone(c, { from: f, at: i * 0.09, seconds: 0.3, volume: 0.12, type: 'triangle' });
  });
}

// A soft digital crackle for the glitch move (03d): a few clicks of filtered noise, under 0.2 s.
export function glitch() {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const seconds = 0.18;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 'glitch', seconds);
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1800, t);
  filter.frequency.exponentialRampToValueAtTime(700, t + seconds);
  filter.Q.value = 1.2;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.05, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  src.connect(filter).connect(gain).connect(c.destination);
  src.start(t);
}

// A dull low thump for a dump that earned nothing.
export function thud() {
  const c = audio();
  if (c) tone(c, { from: 95, to: 45, seconds: 0.3, volume: 0.4, type: 'sine' });
}

// --- brief 03y: one short, quiet sound for everything clickable ---

// Nav items: a soft two step blip.
export function nav() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 880, seconds: 0.05, volume: 0.05, type: 'sine' });
  tone(c, { from: 1320, at: 0.045, seconds: 0.06, volume: 0.04, type: 'sine' });
}

// A panel's [ x ]: a short falling tick.
export function close() {
  const c = audio();
  if (c) tone(c, { from: 1100, to: 520, seconds: 0.06, volume: 0.05, type: 'triangle' });
}

// A mission check box: a click and a bright rising pair.
export function check() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 2200, to: 1200, seconds: 0.02, volume: 0.06, type: 'square' });
  tone(c, { from: 784, at: 0.02, seconds: 0.09, volume: 0.08, type: 'sine' });
  tone(c, { from: 1175, at: 0.08, seconds: 0.16, volume: 0.08, type: 'sine' });
}

// A memory entry saved or removed: a soft low-high pop.
export function edit() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 600, to: 900, seconds: 0.07, volume: 0.06, type: 'sine' });
}

// An object floats up when its panel opens, and settles back down when it closes.
export function lift() {
  const c = audio();
  if (c) tone(c, { from: 420, to: 840, seconds: 0.18, volume: 0.05, type: 'sine' });
}

export function drop() {
  const c = audio();
  if (c) tone(c, { from: 700, to: 300, seconds: 0.16, volume: 0.05, type: 'sine' });
}

// A reward box opens (03f): a soft pop, then a bright little rise.
export function unbox() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 180, to: 70, seconds: 0.08, volume: 0.12, type: 'triangle' });
  tone(c, { from: 660, at: 0.06, seconds: 0.1, volume: 0.06, type: 'sine' });
  tone(c, { from: 990, at: 0.13, seconds: 0.12, volume: 0.06, type: 'sine' });
  tone(c, { from: 1320, at: 0.21, seconds: 0.22, volume: 0.05, type: 'sine' });
}

// The avatar sets off, and arrives.
export function walkStart() {
  const c = audio();
  if (c) tone(c, { from: 300, to: 520, seconds: 0.07, volume: 0.05, type: 'triangle' });
}

export function arrive() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 520, to: 260, seconds: 0.09, volume: 0.05, type: 'triangle' });
}

// The hold-to-edit ring starts filling: a quiet low hum that rises over the hold. Returns a stop
// for when the finger moves or lifts early.
export function holdStart(seconds: number): () => void {
  const c = audio();
  if (!c) return () => {};
  const t = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(180, t);
  osc.frequency.exponentialRampToValueAtTime(360, t + seconds);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.025, t + 0.15);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + seconds + 0.05);
  return () => {
    const now = c.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.stop(now + 0.06);
  };
}

// ...and edit mode opens.
export function holdDone() {
  const c = audio();
  if (!c) return;
  tone(c, { from: 660, seconds: 0.08, volume: 0.07, type: 'triangle' });
  tone(c, { from: 990, at: 0.06, seconds: 0.12, volume: 0.07, type: 'triangle' });
}

// A button names its sound with data-sfx; 'none' when its handler plays one itself.
const NAMED: Record<string, () => void> = { tap, nav, close, check, edit, none: () => {} };

// Every button press anywhere in the app plays its sound (a tick unless it names another), and
// the first touch anywhere wakes the audio. Returns the cleanup.
export function installTapSound(): () => void {
  const wake = () => unlock();
  const onClick = (e: MouseEvent) => {
    const button = e.target instanceof Element ? e.target.closest('button, label.btn, select') : null;
    if (!button) return;
    unlock();
    if ((button as HTMLButtonElement).disabled) return;
    (NAMED[(button as HTMLElement).dataset.sfx ?? 'tap'] ?? tap)();
  };
  document.addEventListener('pointerdown', wake, true);
  document.addEventListener('touchend', wake, true);
  document.addEventListener('click', onClick, true);
  return () => {
    document.removeEventListener('pointerdown', wake, true);
    document.removeEventListener('touchend', wake, true);
    document.removeEventListener('click', onClick, true);
  };
}
