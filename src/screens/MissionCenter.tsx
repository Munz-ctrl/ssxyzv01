import { useRef, useState, type ReactNode } from 'react';
import { Sheet } from '../components/Sheet';
import { missionReward, type Game, type Mission, type MissionEdit } from '../lib/data';

// Mission Center (brief 03c): main questlines with their subs and notes, today, daily warm-ups,
// and what was done or removed. Checking calls /api/mission/check and plays the receipt overlay.
// Editing (an `edit` link per section, or a long press on a mission): rename, move, remove, add.
// 03p: a check or an edit shows at once (App patches the game first); a no from the server puts
// it back and says why here.

type Section = 'main' | 'today' | 'daily';

interface Props {
  game: Game;
  onCheck: (m: Mission) => Promise<string | null>; // null = done; else what went wrong
  onEdit: (e: MissionEdit) => Promise<string | null>;
  onClose: () => void;
  onOptions?: () => void; // opened from the mission board (03y3): its object options
}

const SUBS_SHOWN = 3;
const LONG_PRESS_MS = 550;
const byOrder = (a: Mission, b: Mission) => a.sort - b.sort || a.created_at.localeCompare(b.created_at);

export function MissionCenter({ game, onCheck, onEdit, onClose, onOptions }: Props) {
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Section | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [adding, setAdding] = useState<{ kind: 'main' | 'daily'; title: string } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set()); // expanded subs / notes, by key
  const [showPast, setShowPast] = useState(false);
  const press = useRef<number | null>(null);

  const all = game.missions;
  const live = all.filter((m) => m.status === 'open');
  const mains = live.filter((m) => m.kind === 'main').sort(byOrder);
  const today = live.filter((m) => m.kind === 'today').sort(byOrder).slice(0, 4);
  const dailies = live.filter((m) => m.kind === 'daily').sort((a, b) => Number(b.universal) - Number(a.universal) || byOrder(a, b));
  const checked = new Set(game.checkedToday);
  const past = all
    .filter((m) => m.status !== 'open' && m.kind !== 'daily' && !(m.kind === 'sub' && mains.some((p) => p.id === m.parent_id)))
    .sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at))
    .slice(0, 30);

  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function run(work: () => Promise<string | null>) {
    setError('');
    const err = await work();
    if (err) setError(err);
  }

  const check = (m: Mission) => run(() => onCheck(m));
  const edit = (e: MissionEdit) => run(() => onEdit(e));
  const temp = (m: Mission) => m.id.startsWith('temp-'); // added, the server has not named it yet

  // a long press on a mission opens editing for its section
  const pressable = (section: Section) => ({
    onPointerDown: () => {
      press.current = window.setTimeout(() => setEditing(section), LONG_PRESS_MS);
    },
    onPointerUp: () => press.current && clearTimeout(press.current),
    onPointerLeave: () => press.current && clearTimeout(press.current),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  function box(m: Mission, on: boolean) {
    return (
      <button
        className={`box ${on ? 'on' : ''}`}
        data-sfx="check"
        onClick={() => void check(m)}
        disabled={on || temp(m)}
        aria-label={on ? `${m.title}, done` : `check ${m.title}`}
        aria-pressed={on}
      />
    );
  }

  function row(m: Mission, section: Section, o: { on?: boolean; sub?: boolean; children?: ReactNode } = {}) {
    const { on = false, sub = false, children } = o;
    const isRenaming = renaming?.id === m.id;
    return (
      <div key={m.id} className={`mission ${sub ? 'sub' : ''} ${on ? 'checked' : ''}`}>
        <div className="mission-row">
          {isRenaming ? (
            <form
              className="inline-edit"
              onSubmit={(e) => {
                e.preventDefault();
                const title = renaming.title.trim();
                if (!title) return;
                setRenaming(null);
                void edit({ action: 'rename', mission_id: m.id, title });
              }}
            >
              <input value={renaming.title} onChange={(e) => setRenaming({ id: m.id, title: e.target.value })} autoFocus maxLength={90} aria-label="mission name" />
              <button className="btn">[ save ]</button>
              <button type="button" className="btn" onClick={() => setRenaming(null)}>
                [ x ]
              </button>
            </form>
          ) : (
            <span className="mission-title" {...pressable(section)}>
              {m.title}
            </span>
          )}
          <span className="reward">+{missionReward(m)}</span>
          {box(m, on)}
        </div>
        {editing === section && !isRenaming && m.status === 'open' && !temp(m) && (
          <div className="mission-tools">
            {!m.universal && (
              <button className="link" onClick={() => setRenaming({ id: m.id, title: m.title })}>
                rename
              </button>
            )}
            <button className="link" onClick={() => void edit({ action: 'move', mission_id: m.id, dir: 'up' })}>
              up
            </button>
            <button className="link" onClick={() => void edit({ action: 'move', mission_id: m.id, dir: 'down' })}>
              down
            </button>
            <button className="link" onClick={() => void edit({ action: 'remove', mission_id: m.id })}>
              remove
            </button>
          </div>
        )}
        {children}
      </div>
    );
  }

  // 03y3: a panel shows what helps the player act. Under a mission: its tier, how far it is and
  // the next step. The agent's notes fold behind a small `notes (n)` and are never the main text.
  function meta(m: Mission, subs?: Mission[]) {
    const key = `notes-${m.id}`;
    const bits: string[] = [];
    if (m.tier) bits.push(m.tier);
    if (subs?.length) bits.push(`${subs.filter((x) => x.status === 'done').length}/${subs.length}`);
    const next = subs?.find((x) => x.status === 'open')?.title ?? m.next_steps[0];
    if (next) bits.push(`next: ${next}`);
    if (!bits.length && !m.notes.length) return null;
    return (
      <>
        <div className="mission-meta">
          <span>{bits.join(' · ')}</span>
          {m.notes.length > 0 && (
            <button className={`link notes-toggle ${open.has(key) ? 'on' : ''}`} onClick={() => toggle(key)}>
              notes ({m.notes.length})
            </button>
          )}
        </div>
        {open.has(key) && (
          <div className="notes">
            {[...m.notes].reverse().map((n, i) => (
              <div key={i} className="note-line">
                {n.text}
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  function head(title: string, section?: Section, extra?: string) {
    return (
      <div className="section-head">
        <h3>
          {title}
          {extra && <span className="count"> {extra}</span>}
        </h3>
        {section && (
          <button className={`link ${editing === section ? 'on' : ''}`} onClick={() => setEditing(editing === section ? null : section)}>
            {editing === section ? 'done' : 'edit'}
          </button>
        )}
      </div>
    );
  }

  function add(kind: 'main' | 'daily') {
    if (adding?.kind !== kind) {
      return (
        <button className="link add" onClick={() => setAdding({ kind, title: '' })}>
          + add mission
        </button>
      );
    }
    return (
      <form
        className="inline-edit"
        onSubmit={(e) => {
          e.preventDefault();
          const title = adding.title.trim();
          if (!title) return;
          setAdding(null);
          void edit({ action: 'add', kind, title });
        }}
      >
        <input
          value={adding.title}
          onChange={(e) => setAdding({ kind, title: e.target.value })}
          placeholder={kind === 'main' ? 'a goal' : 'a daily habit'}
          autoFocus
          maxLength={90}
          aria-label="new mission"
        />
        <button className="btn">
          [ add ]
        </button>
        <button type="button" className="btn" onClick={() => setAdding(null)}>
          [ x ]
        </button>
      </form>
    );
  }

  const empty = <p className="empty">nothing yet. say what you're working on.</p>;

  return (
    <Sheet title="mission center" className="missions" onClose={onClose} onOptions={onOptions}>
      {error && <p className="error">{error}</p>}

      <section>
        {head('main', 'main')}
        {!mains.length && empty}
        {mains.map((m) => {
          const subs = all.filter((s) => s.kind === 'sub' && s.parent_id === m.id && s.status !== 'dropped').sort(byOrder);
          const key = `subs-${m.id}`;
          const shown = open.has(key) ? subs : subs.slice(0, SUBS_SHOWN);
          return row(m, 'main', {
              children: (
                <>
                  {meta(m, subs)}
                  {shown.map((s) => row(s, 'main', { sub: true, on: s.status === 'done', children: s.notes.length ? meta(s) : null }))}
                  {subs.length > SUBS_SHOWN && (
                    <button className="link more sub-more" onClick={() => toggle(key)}>
                      {open.has(key) ? 'less' : `more (${subs.length - SUBS_SHOWN})`}
                    </button>
                  )}
                </>
              ),
            });
        })}
        {add('main')}
      </section>

      <section>
        {head('today you could', 'today')}
        {!today.length && empty}
        {today.map((m) => row(m, 'today'))}
      </section>

      <section>
        {head('daily', 'daily', `${dailies.filter((d) => checked.has(d.id)).length}/${dailies.length}`)}
        {dailies.map((m) => row(m, 'daily', { on: checked.has(m.id) }))}
        {add('daily')}
      </section>

      {past.length > 0 && (
        <section>
          <button className="link section-toggle" onClick={() => setShowPast((v) => !v)}>
            done and removed ({past.length}) {showPast ? '-' : '+'}
          </button>
          {showPast &&
            past.map((m) => (
              <div key={m.id} className="past">
                <span>{m.title}</span>
                <span className="reward">{m.status === 'done' ? 'done' : 'removed'}</span>
              </div>
            ))}
        </section>
      )}
    </Sheet>
  );
}
