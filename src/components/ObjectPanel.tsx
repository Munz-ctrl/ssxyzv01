import { useState } from 'react';
import type { Game, ObjectAction, PlacedObject } from '../lib/data';
import { CloseX } from './Sheet';

// The object panel (brief 03f): what it is, where it came from, real or imagined, verified, and
// what you can do with it. It opens when the avatar reaches the object.

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toLowerCase();

export function originOf(item: PlacedObject, game: Game | null): string {
  if (item.mission_id) {
    const quest = game?.missions.find((m) => m.id === item.mission_id);
    return quest ? `from a quest · ${quest.title.toLowerCase()}` : 'from a quest';
  }
  if (item.memory_id) {
    const entry = game?.memory.find((m) => m.id === item.memory_id);
    return entry ? `from memory · ${entry.title.toLowerCase()}` : 'from memory';
  }
  if (item.source_dump_id) {
    const input = game?.history.find((h) => h.id === item.source_dump_id);
    return `from an input · ${day(input?.created_at ?? item.created_at)}`;
  }
  return `added ${day(item.created_at)}`;
}

interface Props {
  item: PlacedObject;
  game: Game | null;
  busy: boolean;
  onAct: (action: ObjectAction | 'move') => void;
  onClose: () => void;
}

export function ObjectPanel({ item, game, busy, onAct, onClose }: Props) {
  const [confirm, setConfirm] = useState(false);
  const name = item.object?.name ?? 'something';
  return (
    <div className="object-panel object-info">
      <div className="card-head">
        <span>{name}</span>
        <CloseX onClose={onClose} />
      </div>
      <div className="object-facts">
        <div>{originOf(item, game)}</div>
        <div>
          {item.reality}
          {item.verified && (
            <>
              {' · verified '}
              <span className="verified" title="verified: from a photo taken in the moment" />
            </>
          )}
        </div>
      </div>
      {confirm ? (
        <div className="object-actions">
          <span>remove it for good?</span>
          <button className="link" disabled={busy} onClick={() => onAct('remove')}>
            [ yes ]
          </button>
          <button className="link" onClick={() => setConfirm(false)}>
            [ no ]
          </button>
        </div>
      ) : (
        <div className="object-actions">
          <button className="link" disabled={busy} onClick={() => onAct('move')}>
            [ move ]
          </button>
          <button className="link" disabled={busy} onClick={() => onAct('rotate')}>
            [ rotate ]
          </button>
          <button className="link" disabled={busy} onClick={() => onAct('store')}>
            [ store ]
          </button>
          <button className="link" disabled={busy} onClick={() => setConfirm(true)}>
            [ remove ]
          </button>
        </div>
      )}
    </div>
  );
}
