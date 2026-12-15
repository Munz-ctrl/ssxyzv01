import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// /api/account (03x): factory reset and delete account, with an in-memory database and bucket.

type Row = Record<string, unknown>;
let tables: Record<string, Row[]> = {};
let files: string[] = [];
const deleted: { id: string; soft: boolean }[] = [];

function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  const q = {
    delete: () => q,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    then: (resolve: (v: { count: number | null; error: { code: string; message: string } | null }) => void) => {
      if (!(table in tables)) return resolve({ count: null, error: { code: 'PGRST205', message: 'no table' } });
      const before = tables[table].length;
      tables[table] = tables[table].filter((r) => !filters.every((f) => f(r)));
      resolve({ count: before - tables[table].length, error: null });
    },
  };
  return q;
}

const storage = {
  from: () => ({
    list: async (dir: string) => {
      const names = new Set<string>();
      const out: { name: string; id: string | null }[] = [];
      for (const f of files.filter((p) => p.startsWith(`${dir}/`))) {
        const rest = f.slice(dir.length + 1);
        const [head, ...tail] = rest.split('/');
        if (names.has(head)) continue;
        names.add(head);
        out.push({ name: head, id: tail.length ? null : 'file' });
      }
      return { data: out, error: null };
    },
    remove: async (paths: string[]) => {
      files = files.filter((f) => !paths.includes(f));
      return { data: [], error: null };
    },
  }),
};

vi.mock('./http.js', async (original) => ({
  ...(await original<typeof import('./http.js')>()),
  admin: () => ({ from, storage, auth: { admin: { deleteUser: async (id: string, soft: boolean) => (deleted.push({ id, soft }), { error: null }) } } }),
  requireUser: async () => 'u1',
}));

const { default: handler } = await import('../account.js');

async function call(body: Row) {
  const out: { status: number; json: Row } = { status: 0, json: {} };
  const res = { status: (c: number) => ((out.status = c), res), json: (j: Row) => ((out.json = j), res) };
  await handler({ method: 'POST', body } as unknown as VercelRequest, res as unknown as VercelResponse);
  return out;
}

beforeEach(() => {
  deleted.length = 0;
  tables = {
    ssx_dumps: [{ user_id: 'u1' }, { user_id: 'u2' }],
    ssx_ledger: [{ user_id: 'u1' }, { user_id: 'u1' }, { user_id: 'u2' }],
    ssx_memory: [{ user_id: 'u1' }],
    ssx_profiles: [{ user_id: 'u1' }, { user_id: 'u2' }],
    ssx_room_objects: [{ user_id: 'u1' }],
    ssx_objects: [
      { id: 'mine', created_by: 'u1', shared: false },
      { id: 'library', created_by: 'u1', shared: true },
      { id: 'theirs', created_by: 'u2', shared: false },
    ],
    ssx_missions: [],
    ssx_mission_checks: [],
    ssx_dump_parts: [],
    ssx_wishlist: [],
    ssx_vault_items: [],
    ssx_animations: [],
    ssx_avatars: [{ user_id: 'u1' }],
    ssx_jobs: [],
    // ssx_location_log missing: the 03x migration is not applied yet
  };
  files = ['u1/avatars/a.png', 'u1/dump-photos/p.jpg', 'u1/objects/o.png', 'u2/avatars/b.png', '_library/objects/l.png'];
});

describe('/api/account (03x)', () => {
  it('needs the typed word', async () => {
    expect((await call({ action: 'reset', confirm: 'yes' })).status).toBe(400);
    expect((await call({ action: 'delete', confirm: 'reset' })).status).toBe(400);
    expect(tables.ssx_dumps).toHaveLength(2);
  });

  it('factory reset: only this player, only ssx_, files too; the sign-in stays', async () => {
    const r = await call({ action: 'reset', confirm: 'reset' });
    expect(r.status).toBe(200);
    for (const t of ['ssx_dumps', 'ssx_ledger', 'ssx_memory', 'ssx_profiles', 'ssx_room_objects', 'ssx_avatars']) {
      expect(tables[t].every((row) => row.user_id !== 'u1')).toBe(true);
    }
    expect(tables.ssx_ledger).toHaveLength(1);
    expect(tables.ssx_objects.map((o) => o.id)).toEqual(['library', 'theirs']);
    expect(files).toEqual(['u2/avatars/b.png', '_library/objects/l.png']);
    expect(deleted).toEqual([]);
  });

  it('delete account: the reset, then a soft delete of the sign-in', async () => {
    const r = await call({ action: 'delete', confirm: 'delete' });
    expect(r.status).toBe(200);
    expect(tables.ssx_profiles).toEqual([{ user_id: 'u2' }]);
    expect(deleted).toEqual([{ id: 'u1', soft: true }]);
  });
});
