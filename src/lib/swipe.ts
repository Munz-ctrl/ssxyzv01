import { useEffect, useRef } from 'react';

// Swipe down closes a portrait panel (brief 03y). Only from the top of its scroll, mostly
// vertical, and quick; the panel follows the finger a little meanwhile.

export const SWIPE_PX = 80;
const SWIPE_MS = 800;

export function isSwipeDown(dy: number, dx: number, ms: number): boolean {
  return dy >= SWIPE_PX && dy > Math.abs(dx) * 1.5 && ms <= SWIPE_MS;
}

// How far the panel (or anything inside it, between the finger and the panel) is scrolled.
function scrolled(target: EventTarget | null, root: HTMLElement): number {
  let sum = 0;
  for (let n = target instanceof Element ? target : null; n; n = n.parentElement) {
    sum += n.scrollTop;
    if (n === root) break;
  }
  return sum;
}

const typing = (t: EventTarget | null) => t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]');

export function useSwipeDown(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number; t: number } | null = null;
    const portrait = () => !window.matchMedia('(orientation: landscape)').matches;
    const reset = () => {
      el.style.transform = '';
      el.style.transition = '';
    };

    const down = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || !portrait() || typing(e.target) || scrolled(e.target, el) > 0) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, t: performance.now() };
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const dy = e.touches[0].clientY - start.y;
      el.style.transition = 'none';
      el.style.transform = dy > 0 ? `translateY(${Math.min(dy * 0.5, 120)}px)` : '';
    };
    const up = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const s = start;
      start = null;
      el.style.transition = 'transform 160ms ease-out';
      el.style.transform = '';
      setTimeout(reset, 180);
      if (isSwipeDown(t.clientY - s.y, t.clientX - s.x, performance.now() - s.t)) latest.current();
    };

    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: true });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      reset();
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [ref]);
}

// No browser menu or text selection from a long press on the room or the bare ui (brief 03y).
// Text fields and panel text are left alone. Returns the cleanup.
const SELECTABLE = 'input, textarea, select, [contenteditable], .sheet, .panel, .popover, .texsheet, .object-panel';
export function installNoCallout(root: HTMLElement | Document = document): () => void {
  const stop = (e: Event) => {
    const t = e.target instanceof Element ? e.target : e.target instanceof Node ? e.target.parentElement : null;
    if (t?.closest('canvas') || !t?.closest(SELECTABLE)) e.preventDefault();
  };
  root.addEventListener('contextmenu', stop);
  root.addEventListener('selectstart', stop);
  return () => {
    root.removeEventListener('contextmenu', stop);
    root.removeEventListener('selectstart', stop);
  };
}
