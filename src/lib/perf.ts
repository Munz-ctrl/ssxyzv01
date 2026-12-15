// ?perf=1 (brief 03p): frames drawn, Scene renders, the last loadGame time and the requests made,
// for the dev overlay. Counting is cheap and always on; only the overlay and the watchdog are
// behind the flag (the watchdog also runs in dev).

export const PERF = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('perf') === '1';

export const perf = {
  frames: 0, // frames the canvas drew
  sceneRenders: 0, // React renders of Scene
  requests: 0, // calls to Supabase and /api
  lastLoad: { ms: 0, what: '' }, // the last loadGame (or part reload) and how long it took
  lastFrameAt: 0,
};

export function countFrame() {
  perf.frames++;
  perf.lastFrameAt = performance.now();
}

export const countSceneRender = () => void perf.sceneRenders++;

export function timed<T>(what: string, work: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  return work().finally(() => {
    perf.lastLoad = { ms: Math.round(performance.now() - t0), what };
  });
}

// The canvas only draws when asked (frameloop "demand"). Anything that animates must keep asking
// while it moves. The watchdog warns when something says it is still moving but no frame has been
// drawn for a while and none is waiting to be drawn: it changed on a frame nobody asked for, so
// it froze. (A frame that is only slow, with the next one already asked for, is not a freeze.)
let framesAsked: () => number = () => 0;
export const setFramesAsked = (fn: () => number) => void (framesAsked = fn);
const moving = new Map<string, () => boolean>();
export function watchAnimation(name: string, isMoving: () => boolean): () => void {
  if (!WATCH) return () => {};
  const key = `${name}#${moving.size}-${Math.random().toString(36).slice(2, 6)}`;
  moving.set(key, isMoving);
  return () => moving.delete(key);
}

const WATCH = PERF || import.meta.env.DEV;
const warned = new Set<string>();
if (WATCH && typeof window !== 'undefined') {
  window.setInterval(() => {
    const now = performance.now();
    if (document.hidden || now - perf.lastFrameAt < 200 || framesAsked() > 0) return;
    for (const [key, isMoving] of moving) {
      const name = key.split('#')[0];
      if (isMoving() && !warned.has(name)) {
        warned.add(name);
        console.warn(`[perf] ${name} is still moving but no frame was asked for`);
      }
    }
  }, 250);
}

if (PERF && typeof window !== 'undefined') {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/rest/v1/') || url.includes('/api/') || url.includes('/storage/v1/object/sign')) perf.requests++;
    return real(input, init);
  };
  (window as unknown as { __perf: typeof perf }).__perf = perf;
}
