import { useState } from 'react';
import { Cubes } from '../components/Cube';
import { Sheet } from '../components/Sheet';
import type { Game, HistoryEntry, Trace } from '../lib/data';

// Input History (brief 03c): newest first, grouped by day. Tap an input for the hidden AI
// response and what it changed (memory, missions, location, the ledger lines).
// 03y3: an input that was saved but not read offers [ try again ]. Admins get a `trace` toggle on
// each input (what the sorter planned and why, what each agent did or skipped, the event and place
// it found, time, model and tokens per call) and today's counts at the top.

const dayKey = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).toLowerCase();
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const reasonName = (r: string) => r.replace(/^mission_tier_/, 'mission ').replace(/_/g, ' ');
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const sameDay = (iso: string, now = new Date()) => new Date(iso).toDateString() === now.toDateString();

interface Props {
  game: Game;
  onClose: () => void;
  onOptions?: () => void;
  admin?: boolean;
  onRetry?: (dumpId: string) => Promise<string | null>; // null = read now; else what went wrong
}

export function History({ game, onClose, onOptions, admin = false, onRetry }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [tracing, setTracing] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);

  const days: { key: string; entries: HistoryEntry[] }[] = [];
  for (const d of game.history) {
    const key = dayKey(d.created_at);
    const last = days[days.length - 1];
    if (last?.key === key) last.entries.push(d);
    else days.push({ key, entries: [d] });
  }
  const today = game.history.filter((d) => sameDay(d.created_at));

  async function again(id: string) {
    if (!onRetry || retrying) return;
    setRetrying(id);
    setError(null);
    const err = await onRetry(id);
    if (err) setError({ id, text: err });
    setRetrying(null);
  }

  return (
    <Sheet title="input history" className="history" onClose={onClose} onOptions={onOptions}>
      {admin && (
        <p className="trace-summary">
          today · {today.length} {today.length === 1 ? 'input' : 'inputs'} · {today.filter((d) => d.failed).length} failed
        </p>
      )}
      {!game.history.length && <p className="empty">nothing yet.</p>}
      {days.map(({ key, entries }) => (
        <section key={key}>
          <h3>{key}</h3>
          {entries.map((d) => {
            const expanded = open === d.id;
            const quiet = d.spam || d.risk;
            return (
              <article key={d.id} className="card input">
                <button className="input-head" onClick={() => setOpen(expanded ? null : d.id)} aria-expanded={expanded} disabled={quiet && !admin}>
                  <span className="when">{time(d.created_at)}</span>
                  <span className="dump-text">{d.spam ? '...' : d.inputType === 'photo' && !d.text ? '[ photo ]' : d.text}</span>
                  {!quiet && d.cubes !== 0 && (
                    <span className="reward">
                      <Cubes n={signed(d.cubes)} />
                    </span>
                  )}
                </button>
                {d.failed && !quiet && (
                  <div className="not-read">
                    <span>saved, not read yet.</span>
                    <button className="link" disabled={!!retrying} onClick={() => void again(d.id)}>
                      {retrying === d.id ? '[ ... ]' : '[ try again ]'}
                    </button>
                  </div>
                )}
                {error?.id === d.id && <p className="error">{error.text}</p>}
                {expanded && (
                  <div className="input-more">
                    {!quiet && d.response && <p className="response">{d.response}</p>}
                    {!quiet &&
                      d.changes.map((c, i) => (
                        <div key={i} className="change">
                          {c}
                        </div>
                      ))}
                    {!quiet &&
                      d.ledger.map((l, i) => (
                        <div key={`l${i}`} className="ledger-line">
                          {signed(l.delta)} {reasonName(l.reason)}
                        </div>
                      ))}
                    {!quiet && !d.response && !d.changes.length && !d.ledger.length && !d.failed && <div className="when">nothing changed.</div>}
                    {admin && (
                      <button className={`link trace-toggle ${tracing === d.id ? 'on' : ''}`} onClick={() => setTracing(tracing === d.id ? null : d.id)}>
                        [ trace ]
                      </button>
                    )}
                    {admin && tracing === d.id && <TraceView route={d.route} />}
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

// memory edits are { op, block, title }; mission edits and every skip are already lines
const line = (x: unknown) => {
  if (typeof x === 'string') return x;
  const e = x as { op?: string; block?: string; title?: string };
  return e && e.op ? `${e.op} ${e.block ?? ''}: ${e.title ?? ''}` : JSON.stringify(x);
};
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(line) : []);

// Why the agents did what they did, for shaping them.
function TraceView({ route }: { route: Trace | null }) {
  if (!route) return <pre className="trace">no trace: this input came before 03b.</pre>;
  const out: string[] = [];
  if (route.fallback) out.push('sorter: could not read it');
  for (const p of route.plan ?? []) out.push(`plan · ${p.agent}: ${p.reason}`);
  if (route.ran) out.push(`ran · ${route.ran.join(', ') || 'none'}`);
  if (route.failed?.length) out.push(`failed · ${route.failed.join(', ')}${route.retries ? ` (retried ${route.retries}x)` : ''}`);
  for (const [agent, r] of Object.entries(route.results ?? {})) {
    if (r === 'failed') {
      out.push(`${agent} · failed`);
      continue;
    }
    if (!r || typeof r !== 'object') continue;
    const res = r as Record<string, unknown>;
    if (agent === 'locator') {
      out.push(`locator · ${(res.city as string) ?? '?'}`);
      continue;
    }
    for (const e of asList(res.edits)) out.push(`${agent} · ${e}`);
    for (const e of asList(res.done)) out.push(`${agent} · done ${e}`);
    for (const e of asList(res.skipped)) out.push(`${agent} · skipped ${e}`);
  }
  if (route.event) out.push(`event · ${route.event.what} · ${route.event.date ?? 'no date'} ("${route.event.when_text}")`);
  if (route.place) out.push(`place · ${route.place}`);
  const t = route.trace;
  if (t) {
    for (const c of t.calls) {
      const tokens = c.input_tokens !== undefined ? ` · ${c.input_tokens} in / ${c.output_tokens ?? 0} out` : '';
      out.push(`${c.agent} · ${c.model} · ${(c.ms / 1000).toFixed(1)} s${tokens}${c.attempt > 1 ? ' · retry' : ''}${c.ok ? '' : ` · error: ${c.error ?? '?'}`}`);
    }
    out.push(`total · ${(t.ms / 1000).toFixed(1)} s`);
  } else {
    out.push('no timing: this input came before 03y3.');
  }
  return <pre className="trace">{out.join('\n')}</pre>;
}
