import { useEffect, useRef, useState } from 'react';
import anim from '../../config/animation.json';
import {
  adminList,
  adminStarters,
  inspectSheet,
  makeStarterPicture,
  objectStatus,
  publishSheet,
  uploadSheet,
  type AdminList,
  type AdminRow,
  type AdminStarter,
  type SheetReport,
  type SheetTarget,
} from '../lib/data';
import { AVATAR } from '../scene/camera';
import { Cubes } from '../components/Cube';

// /admin (brief 03d): Munzir's animation desk. Open walk requests with their time left, an upload
// per request, and `upload for any avatar` for testing. Every sheet is checked and fitted on the
// server, previewed walking on a tile here, then published. The server says 404 to everyone not
// in ADMIN_USER_IDS, and this page then shows nothing but that.

type Kind = SheetTarget['kind'];

const hoursLeft = (iso: string | null) => (iso ? Math.round((new Date(iso).getTime() - Date.now()) / 3600000) : null);

function status(r: AdminRow) {
  const h = hoursLeft(r.due_at);
  if (r.status === 'refunded') return 'refunded, still open';
  if (h === null) return r.status;
  return h > 0 ? `${h} h left` : 'overdue';
}

export function Admin({ onExit }: { onExit: () => void }) {
  const [list, setList] = useState<AdminList | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [target, setTarget] = useState<{ avatar_id: string; request_id?: string; player: string; kind: Kind } | null>(null);

  const load = async () => {
    try {
      setList(await adminList());
      setError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'not found') setHidden(true);
      else setError(msg || 'could not load.');
    }
  };
  useEffect(() => {
    void load();
  }, []);

  if (hidden) {
    return (
      <div className="sheet admin">
        <h2>not found</h2>
        <button className="link" onClick={onExit}>
          back to the room
        </button>
      </div>
    );
  }

  return (
    <div className="sheet admin">
      <div className="card-head">
        <h2>admin · animations</h2>
        <button className="link" onClick={onExit}>
          [ x ]
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {!list && !error && <p className="empty">loading...</p>}

      {list && (
        <>
          {list.refunded > 0 && <p className="empty">{list.refunded} overdue request(s) refunded just now.</p>}
          {list.email && <p className="empty">new requests reach you by: {list.email === 'resend' ? 'email (resend)' : 'this page only (no email sender set)'}</p>}
          <section>
            <h3>open requests</h3>
            {!list.open.length && <p className="empty">none.</p>}
            {list.open.map((r) => (
              <div key={r.id} className="admin-row">
                {r.thumb ? <img src={r.thumb} alt="" className="thumb" /> : <span className="thumb" />}
                <span className="admin-what">
                  {r.player} · {r.kind} · <Cubes n={r.price} />
                  <span className="when"> {status(r)}</span>
                </span>
                {r.avatar_id && (
                  <button className="btn" onClick={() => setTarget({ avatar_id: r.avatar_id!, request_id: r.id, player: r.player, kind: r.kind as Kind })}>
                    [ upload ]
                  </button>
                )}
              </div>
            ))}
          </section>

          {target && <Upload key={`${target.avatar_id}-${target.request_id ?? ''}`} target={target} onDone={() => (setTarget(null), void load())} onCancel={() => setTarget(null)} />}

          <section>
            <h3>upload for any avatar</h3>
            <div className="admin-avatars">
              {list.avatars.map((a) => (
                <button key={a.id} className={`admin-avatar ${target?.avatar_id === a.id && !target.request_id ? 'on' : ''}`} onClick={() => setTarget({ avatar_id: a.id, player: a.player, kind: 'walk' })}>
                  {a.thumb ? <img src={a.thumb} alt="" className="thumb" /> : <span className="thumb" />}
                  <span>{a.player}</span>
                </button>
              ))}
            </div>
          </section>

          <Starters />

          <section>
            <h3>live</h3>
            {!list.recent.length && <p className="empty">none yet.</p>}
            {list.recent.map((r) => (
              <div key={r.id} className="admin-row">
                {r.thumb ? <img src={r.thumb} alt="" className="thumb" /> : <span className="thumb" />}
                <span className="admin-what">
                  {r.player} · {r.name ?? r.kind}
                  <span className="when"> {r.ready_at ? new Date(r.ready_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toLowerCase() : ''}</span>
                </span>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

// 03y3: the starter objects every player can place for free. A card starter (the mission board)
// can get its picture made once through the object pipeline; until then the repo picture shows.
function Starters() {
  const [starters, setStarters] = useState<AdminStarter[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = () => adminStarters().then((r) => setStarters(r.starters), (err) => setNote(err instanceof Error ? err.message : 'could not load'));
  useEffect(() => void load(), []);

  async function make(key: string) {
    setBusy(key);
    setNote('');
    try {
      const { job_id } = await makeStarterPicture(key);
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        const job = await objectStatus(job_id);
        if (job.status === 'failed') throw new Error(job.error ?? 'the picture failed');
        if (job.status === 'done') break;
      }
      await load();
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'the picture failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <h3>starters</h3>
      {note && <p className="error">{note}</p>}
      {!starters && !note && <p className="empty">loading.</p>}
      {starters?.map((s) => (
        <div key={s.key} className="admin-row">
          {s.picture ? <img src={s.picture} alt="" className="thumb" /> : <span className="thumb" />}
          <span className="admin-what">
            {s.name} · {s.look}
            <span className="when"> {s.made ? 'made' : 'placeholder'}</span>
          </span>
          {s.look === 'card' && (
            <button className="btn" disabled={!!busy} onClick={() => void make(s.key)}>
              {busy === s.key ? '[ ... ]' : s.made ? '[ make again ]' : '[ make picture ]'}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function Upload({ target, onDone, onCancel }: { target: { avatar_id: string; request_id?: string; player: string; kind: Kind }; onDone: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<Kind>(target.kind === 'custom' ? 'custom' : target.kind);
  const [custom, setCustom] = useState({ name: '', cols: 8, rows: 1, fps: 8 });
  const [path, setPath] = useState('');
  const [report, setReport] = useState<SheetReport | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const sheet = (): SheetTarget => ({
    avatar_id: target.avatar_id,
    kind,
    path,
    ...(target.request_id && kind === target.kind ? { request_id: target.request_id } : {}),
    ...(kind === 'custom' ? custom : {}),
  });

  async function run(what: string, work: () => Promise<void>) {
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something broke.');
    } finally {
      setBusy('');
    }
  }

  const pick = (file: File | undefined) =>
    file &&
    run('checking', async () => {
      setReport(null);
      setPreview(null);
      const p = await uploadSheet(target.avatar_id, file);
      setPath(p);
      const r = await inspectSheet({ ...sheet(), path: p });
      setReport(r.report);
      setPreview(r.preview);
    });

  return (
    <section className="admin-upload">
      <div className="card-head">
        <h3>
          {target.player} · {target.request_id ? 'request' : 'test upload'}
        </h3>
        <button className="link" onClick={onCancel}>
          [ x ]
        </button>
      </div>
      <div className="pop-row">
        {(['walk', 'idle', 'custom'] as Kind[]).map((k) => (
          <button key={k} className={`link ${kind === k ? 'on' : ''}`} onClick={() => (setKind(k), setReport(null), setPreview(null))}>
            {k}
          </button>
        ))}
      </div>
      {kind === 'custom' && (
        <div className="pop-row admin-custom">
          <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="name" aria-label="name" />
          {(['cols', 'rows', 'fps'] as const).map((f) => (
            <label key={f}>
              {f} <input type="number" value={custom[f]} min={1} max={f === 'rows' ? 8 : f === 'cols' ? 16 : 30} onChange={(e) => setCustom({ ...custom, [f]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
      )}
      <p className="empty">
        {kind === 'walk' ? '8 x 8 cells' : kind === 'idle' ? '3 x 4 cells' : `${custom.cols} x ${custom.rows} cells`}, transparent png, frames {AVATAR.canvas_px.join(' x ')} on the template.
      </p>
      <input type="file" accept="image/png" onChange={(e) => void pick(e.target.files?.[0])} disabled={!!busy} aria-label="sheet" />
      {busy && <p className="empty">{busy}...</p>}
      {error && <p className="error">{error}</p>}

      {report && (
        <div className="admin-report">
          <div>
            {report.width} x {report.height} · {report.cols} x {report.rows} · {report.fps} fps
          </div>
          {report.fit && (
            <div className="when">
              fit: scale {report.fit.scale.toFixed(3)}, offset {Math.round(report.fit.dx)}, {Math.round(report.fit.dy)} · feet rise or sink {report.drift} px
            </div>
          )}
          {report.errors.map((e) => (
            <div key={e} className="error">
              {e}
            </div>
          ))}
          {report.warnings.map((w) => (
            <div key={w} className="when">
              ! {w}
            </div>
          ))}
          {preview && report.fit && <SheetPreview url={preview} report={report} kind={kind} />}
          {report.ok && (
            <button
              className="btn"
              disabled={!!busy}
              onClick={() =>
                void run('publishing', async () => {
                  await publishSheet(sheet());
                  onDone();
                })
              }
            >
              [ publish ]
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// The fitted sheet on a floor tile, cycling through every direction, with the ankle cross:
// feet should stay on the cross (no sliding, no floating).
function SheetPreview({ url, report, kind }: { url: string; report: SheetReport; kind: Kind }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let raf = 0;
    const fit = report.fit!;
    const [cw, ch] = AVATAR.canvas_px;
    const [ax, ay] = AVATAR.anchor_px;
    const scale = 0.32; // canvas px per avatar px
    const frames = kind === 'walk' ? Math.min(anim.walk.frames, report.cols) : kind === 'idle' ? Math.min(anim.idle.frames, report.cols) : report.cols;
    const names = kind === 'walk' ? anim.walk.rows : kind === 'idle' ? anim.idle.rows : [];
    const draw = (t: number) => {
      const c = canvas.current?.getContext('2d');
      if (!c) return;
      const row = Math.floor(t / 1600) % report.rows;
      const frame = Math.floor((t / 1000) * report.fps) % frames;
      c.clearRect(0, 0, cw * scale, ch * scale);
      c.fillStyle = '#b3b3b3';
      c.fillRect(0, 0, cw * scale, ch * scale);
      // a 1 m floor tile under the anchor, as the room camera sees it
      const tile = (AVATAR.person_height_px / AVATAR.person_height_m) * scale;
      const [tx, ty] = [ax * scale, ay * scale];
      c.strokeStyle = '#fff';
      c.beginPath();
      c.moveTo(tx - tile * 0.71, ty);
      c.lineTo(tx, ty - tile * 0.39);
      c.lineTo(tx + tile * 0.71, ty);
      c.lineTo(tx, ty + tile * 0.39);
      c.closePath();
      c.stroke();
      const [fw, fh] = fit.frame;
      const [ox, oy] = fit.rows?.[row] ?? [0, 0];
      c.drawImage(img, frame * fw, row * fh, fw, fh, (fit.dx + ox) * scale, (fit.dy + oy) * scale, fw * fit.scale * scale, fh * fit.scale * scale);
      c.strokeStyle = '#d00';
      c.beginPath();
      c.moveTo(tx - 6, ty);
      c.lineTo(tx + 6, ty);
      c.moveTo(tx, ty - 6);
      c.lineTo(tx, ty + 6);
      c.stroke();
      c.fillStyle = '#000';
      c.font = '11px "Space Mono", monospace';
      c.fillText(names[row] ?? `row ${row + 1}`, 6, 14);
      raf = requestAnimationFrame(draw);
    };
    img.onload = () => (raf = requestAnimationFrame(draw));
    img.src = url;
    return () => cancelAnimationFrame(raf);
  }, [url, report, kind]);
  return <canvas ref={canvas} width={AVATAR.canvas_px[0] * 0.32} height={AVATAR.canvas_px[1] * 0.32} className="admin-preview" />;
}
