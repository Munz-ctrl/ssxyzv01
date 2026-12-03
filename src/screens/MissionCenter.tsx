import { useState } from 'react';
import { completeMission, type ApiResult, type Game } from '../lib/data';

// Mission Center, 03a version: today's open missions with their steps and [ done ].
// 03b and 03c bring questlines, Today and daily warm-ups.

interface Props {
  game: Game;
  onDone: (result: ApiResult) => void;
}

export function MissionCenter({ game, onDone }: Props) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function done(id: string) {
    if (busy) return;
    setBusy(id);
    setError('');
    try {
      onDone(await completeMission(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="sheet">
      <h2>mission center</h2>
      {error && <p className="error">{error}</p>}
      {!game.missions.length && <p className="empty">none open. say a plan to start one.</p>}
      {game.missions.map((m) => (
        <article key={m.id} className="card">
          <div className="card-head">
            <span>{m.title}</span>
            <button className="btn" onClick={() => void done(m.id)} disabled={!!busy}>
              {busy === m.id ? '[ ... ]' : '[ done ]'}
            </button>
          </div>
          {m.next_steps.map((step, i) => (
            <div key={i} className="step">
              {i + 1}. {step}
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
