import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import type { Game, HistoryEntry } from '../lib/data';
import { Cubes } from '../components/Cube';

// Input History (brief 03c): newest first, grouped by day. Tap an input for the hidden AI
// response and what it changed (memory, missions, location, the ledger lines).

const dayKey = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).toLowerCase();
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const reasonName = (r: string) => r.replace(/^mission_tier_/, 'mission ').replace(/_/g, ' ');
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export function History({ game, onClose }: { game: Game; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);

  const days: { key: string; entries: HistoryEntry[] }[] = [];
  for (const d of game.history) {
    const key = dayKey(d.created_at);
    const last = days[days.length - 1];
    if (last?.key === key) last.entries.push(d);
    else days.push({ key, entries: [d] });
  }

  return (
    <Sheet title="input history" className="history" onClose={onClose}>
      {!game.history.length && <p className="empty">nothing yet.</p>}
      {days.map(({ key, entries }) => (
        <section key={key}>
          <h3>{key}</h3>
          {entries.map((d) => {
            const expanded = open === d.id;
            const quiet = d.spam || d.risk;
            return (
              <article key={d.id} className="card input">
                <button className="input-head" onClick={() => setOpen(expanded ? null : d.id)} aria-expanded={expanded} disabled={quiet}>
                  <span className="when">{time(d.created_at)}</span>
                  <span className="dump-text">{d.spam ? '...' : d.inputType === 'photo' && !d.text ? '[ photo ]' : d.text}</span>
                  {!quiet && d.cubes !== 0 && <span className="reward"><Cubes n={signed(d.cubes)} /></span>}
                </button>
                {expanded && !quiet && (
                  <div className="input-more">
                    {d.response && <p className="response">{d.response}</p>}
                    {d.changes.map((c, i) => (
                      <div key={i} className="change">
                        {c}
                      </div>
                    ))}
                    {d.ledger.map((l, i) => (
                      <div key={`l${i}`} className="ledger-line">
                        {signed(l.delta)} {reasonName(l.reason)}
                      </div>
                    ))}
                    {!d.response && !d.changes.length && !d.ledger.length && <div className="when">nothing changed.</div>}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      ))}
    </Sheet>
  );
}
