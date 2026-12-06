import { Fragment, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { edit as editSound } from '../lib/sfx';
import { addMemory, blockName, ITEM_PRICE, removeMemory, updateMemory, type Game, type MemoryEntry, type PlacedObject } from '../lib/data';

// Memory (brief 03c): what the memory agent keeps about the player, by block. Tap an entry to edit
// it; the dot marks entries the player wrote or edited, which the agent never changes.

export const BLOCK_ORDER = ['about', 'current_situation', 'places', 'people', 'work', 'habits', 'possessions', 'other'];

interface Props {
  game: Game;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
  objects?: PlacedObject[]; // 03f: possessions can be placed, stored things listed as my stuff
  onPlace?: (memoryId: string) => Promise<string | null>; // null = done; else what went wrong
  onPlaceStored?: (roomObjectId: string) => Promise<string | null>;
}

type Draft = { id: string | null; block: string; title: string; body: string };

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toLowerCase();

export function Memory({ game, onChanged, onClose, objects = [], onPlace, onPlaceStored }: Props) {
  const [placing, setPlacing] = useState<string | null>(null);
  const stored = objects.filter((o) => o.state === 'stored' && o.object);

  async function place(key: string, run: () => Promise<string | null>) {
    if (placing) return;
    setPlacing(key);
    setError('');
    const err = await run();
    if (err) setError(err);
    setPlacing(null);
  }

  // under a possessions entry: [ place ] (made now, or the one made before comes back out)
  const placeRow = (m: MemoryEntry) => {
    if (m.block !== 'possessions' || !onPlace || draft?.id === m.id) return null;
    const linked = objects.find((o) => o.memory_id === m.id);
    if (linked && linked.state !== 'stored') return <span className="when memory-place">in your space</span>;
    const free = !!linked;
    return (
      <div className="memory-place">
        <button
          className="link"
          disabled={!!placing}
          onClick={() => void place(m.id, () => (linked && onPlaceStored ? onPlaceStored(linked.id) : onPlace(m.id)))}
        >
          {placing === m.id ? '[ ... ]' : free ? '[ place ]' : `[ place · ${ITEM_PRICE} 🧊 ]`}
        </button>
      </div>
    );
  };

  const myStuff = stored.length > 0 && onPlaceStored && (
    <section key="my-stuff" className="my-stuff">
      <h3>my stuff</h3>
      {stored.map((o) => (
        <div key={o.id} className="stuff-row">
          <span>{o.object!.name}</span>
          <button className="link" disabled={!!placing} onClick={() => void place(o.id, () => onPlaceStored(o.id))}>
            {placing === o.id ? '[ ... ]' : '[ place ]'}
          </button>
        </div>
      ))}
    </section>
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addBlock, setAddBlock] = useState('about');

  const byBlock = BLOCK_ORDER.map((b) => ({ block: b, entries: game.memory.filter((m) => (BLOCK_ORDER.includes(m.block) ? m.block : 'other') === b) }));
  const shown = byBlock.filter((b) => b.entries.length || draft?.block === b.block);

  async function save() {
    if (!draft || busy) return;
    const title = draft.title.trim();
    if (!title) return setError('needs a title');
    setBusy(true);
    setError('');
    try {
      if (draft.id) await updateMemory(draft.id, title, draft.body);
      else await addMemory(draft.block, title, draft.body);
      await onChanged();
      editSound();
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await removeMemory(id);
      await onChanged();
      editSound();
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setBusy(false);
    }
  }

  const form = (d: Draft) => (
    <form
      className="memory-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input value={d.title} onChange={(e) => setDraft({ ...d, title: e.target.value })} placeholder="title" maxLength={80} autoFocus aria-label="title" />
      <textarea value={d.body} onChange={(e) => setDraft({ ...d, body: e.target.value })} placeholder="details" maxLength={400} rows={3} aria-label="details" />
      <div className="memory-actions">
        <button className="btn" data-sfx="none" disabled={busy}>
          {busy ? '[ ... ]' : '[ save ]'}
        </button>
        <button type="button" className="btn" onClick={() => setDraft(null)}>
          [ cancel ]
        </button>
        {d.id && (
          <button type="button" className="link" data-sfx="none" disabled={busy} onClick={() => void remove(d.id!)}>
            remove
          </button>
        )}
      </div>
    </form>
  );

  const entry = (m: MemoryEntry) =>
    draft?.id === m.id ? (
      <div key={m.id} className="memory-entry">
        {form(draft)}
      </div>
    ) : (
      <button key={m.id} className="memory-entry" onClick={() => setDraft({ id: m.id, block: m.block, title: m.title, body: m.body })}>
        <span className="memory-title">
          {m.title}
          {m.edited_by_player && <span className="dot" aria-label="edited by you" title="edited by you" />}
        </span>
        {m.body && <span className="memory-body">{m.body}</span>}
        <span className="when">from {day(m.created_at)}</span>
      </button>
    );

  return (
    <Sheet title="memory" className="memory" onClose={onClose}>
      <p className="empty">what sunsex knows about you. edit anything.</p>
      {error && <p className="error">{error}</p>}
      {!game.memory.length && !draft && <p className="empty">nothing yet. it fills in as you talk.</p>}

      {shown.map(({ block, entries }) => [
        <section key={block}>
          <h3>{blockName(block)}</h3>
          {entries.map((m) => (
            <Fragment key={m.id}>
              {entry(m)}
              {placeRow(m)}
            </Fragment>
          ))}
          {draft && !draft.id && draft.block === block ? (
            <div className="memory-entry">{form(draft)}</div>
          ) : (
            <button className="link add" onClick={() => setDraft({ id: null, block, title: '', body: '' })}>
              + add
            </button>
          )}
        </section>,
        block === 'possessions' ? myStuff : null,
      ])}
      {!shown.some((b) => b.block === 'possessions') && myStuff}

      {/* empty blocks are hidden, so new entries for them start here */}
      {!draft && (
        <div className="memory-new">
          <button className="link add" onClick={() => setDraft({ id: null, block: addBlock, title: '', body: '' })}>
            + add to
          </button>
          <select value={addBlock} onChange={(e) => setAddBlock(e.target.value)} aria-label="block">
            {BLOCK_ORDER.map((b) => (
              <option key={b} value={b}>
                {blockName(b)}
              </option>
            ))}
          </select>
        </div>
      )}
    </Sheet>
  );
}
