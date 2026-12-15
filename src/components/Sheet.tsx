import { useRef, type ReactNode } from 'react';
import { useSwipeDown } from '../lib/swipe';

// Every panel closes at once from a `[ x ]` in its top right (brief 03y), with the close sound.
export function CloseX({ onClose, label = 'close' }: { onClose: () => void; label?: string }) {
  return (
    <button className="link close-x" data-sfx="close" onClick={onClose} aria-label={label}>
      [ x ]
    </button>
  );
}

// A window in the slot (mission center, memory, input history, avatar): its title, the `[ x ]`,
// and swipe down closes it in portrait. A window opened by tapping an object (03y3, the mission
// board) also gets a small `[ ... ]` with that object's options.
export function Sheet({
  title,
  className = '',
  onClose,
  onOptions,
  children,
}: {
  title: string;
  className?: string;
  onClose: () => void;
  onOptions?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSwipeDown(ref, onClose);
  return (
    <div ref={ref} className={`sheet ${className}`}>
      <div className="card-head sheet-head">
        <h2>{title}</h2>
        {onOptions && (
          <button className="link sheet-options" onClick={onOptions} aria-label="object options">
            [ ... ]
          </button>
        )}
        <CloseX onClose={onClose} />
      </div>
      {children}
    </div>
  );
}
