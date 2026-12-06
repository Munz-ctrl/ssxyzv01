import { useEffect, useRef, useState } from 'react';

// Top right: `mission center / memory / input history`. Tapping the open one again closes it and
// the room is back (there is no home link). On narrow portrait screens the links sit behind a
// menu icon so they never run into the corner text.

export type Window = 'missions' | 'memory' | 'history';

export const WINDOWS: { id: Window; label: string }[] = [
  { id: 'missions', label: 'mission center' },
  { id: 'memory', label: 'memory' },
  { id: 'history', label: 'input history' },
];

interface Props {
  open: string | null;
  onToggle: (w: Window) => void;
}

export function Nav({ open, onToggle }: Props) {
  const [menu, setMenu] = useState(false);
  const root = useRef<HTMLElement>(null);

  // the list closes when a window opens or closes, and on any press outside it
  useEffect(() => setMenu(false), [open]);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [menu]);

  const links = (after?: () => void) =>
    WINDOWS.map((w) => (
      <button
        key={w.id}
        className={`link ${open === w.id ? 'on' : ''}`}
        data-sfx="nav"
        onClick={() => {
          onToggle(w.id);
          after?.();
        }}
      >
        {w.label}
      </button>
    ));

  return (
    <nav className="tabs" ref={root}>
      <div className="nav-links">{links()}</div>
      <button className={`icon nav-menu ${menu ? 'on' : ''}`} data-sfx="nav" onClick={() => setMenu((m) => !m)} aria-label="menu" aria-expanded={menu}>
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M1 2.5h10M1 6h10M1 9.5h10" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {menu && <div className="nav-list">{links(() => setMenu(false))}</div>}
    </nav>
  );
}
