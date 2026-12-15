import { useState } from 'react';
import cubeRules from '../../config/cubes.json';
import profileConfig from '../../config/profile_questions.json';
import { answerProfile, type ApiResult, type Game } from '../lib/data';
import { Cubes } from './Cube';

// The profile questions (03d2, moved to the top of Memory in 03d3). Answer one: it goes to memory,
// +profile_question cubes once. The bar shows how many are done and goes away once all are;
// answers stay editable as memory entries.

const QUESTIONS = profileConfig.questions;
const PROFILE_CUBES = cubeRules.profile_question;

export function ProfileQuestions({ game, onDone }: { game: Game; onDone: (r: ApiResult) => void }) {
  const answered = new Set(game.profileAnswered);
  const open = QUESTIONS.filter((q) => !answered.has(q.id));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!open.length) return null;
  const done = QUESTIONS.length - open.length;

  async function save(id: string) {
    const text = (drafts[id] ?? '').trim();
    if (!text || busy) return;
    setBusy(id);
    setError('');
    try {
      onDone(await answerProfile(id, text));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke. try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="profile-questions">
      <div className="ma-bar" aria-label="profile completion">
        <span className="progress">
          <span className="fill" style={{ width: `${(done / QUESTIONS.length) * 100}%` }} />
        </span>
        <span className="ma-percent">{Math.round((done / QUESTIONS.length) * 100)}%</span>
      </div>
      <div className="questions">
        {open.map((q) => (
          <form
            key={q.id}
            className="question"
            onSubmit={(e) => {
              e.preventDefault();
              void save(q.id);
            }}
          >
            <label>
              <span className="q-text">
                {q.question}{' '}
                <span className="reward">
                  <Cubes n={`+${PROFILE_CUBES}`} />
                </span>
              </span>
              <input value={drafts[q.id] ?? ''} maxLength={400} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))} disabled={busy === q.id} />
            </label>
            {!!(drafts[q.id] ?? '').trim() && (
              <button className="btn" data-sfx="none" disabled={!!busy}>
                {busy === q.id ? '[ ... ]' : '[ save ]'}
              </button>
            )}
          </form>
        ))}
        {error && <p className="error">{error}</p>}
      </div>
    </section>
  );
}
