import { Receipt } from '../components/Receipt';
import type { Game } from '../lib/data';

const stamp = (iso: string) =>
  new Date(iso)
    .toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    .toLowerCase();

// Input History, 03a version: each input with its receipt. 03c adds the response and what changed.
export function History({ game }: { game: Game }) {
  return (
    <div className="sheet">
      <h2>input history</h2>
      {!game.history.length && <p className="empty">nothing yet.</p>}
      {game.history.map((d) => (
        <article key={d.id} className="card">
          <div className="when">{stamp(d.created_at)}</div>
          <p className="dump-text">{d.text}</p>
          <Receipt lines={d.receipt} />
        </article>
      ))}
    </div>
  );
}
