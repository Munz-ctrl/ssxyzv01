import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// /api/dump end to end with an in-memory database and scripted agents: the "done when" cases of
// brief 03b that do not need the real model (route -> agents -> writes -> receipt).

type Row = Record<string, unknown>;
let tables: Record<string, Row[]> = {};
let ids = 0;

function from(table: string) {
  const rows = (tables[table] ??= []);
  const filters: ((r: Row) => boolean)[] = [];
  let action: 'select' | 'insert' | 'update' | 'delete' = 'select';
  let payload: Row | Row[] | null = null;
  let one: 'single' | 'maybe' | null = null;
  let limit = Infinity;
  const q = {
    select: () => q,
    order: () => q,
    range: () => q,
    limit: (n: number) => ((limit = n), q),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
    gt: (k: string, v: number) => (filters.push((r) => (r[k] as number) > v), q),
    gte: (k: string, v: string) => (filters.push((r) => String(r[k] ?? '') >= v), q),
    lt: (k: string, v: string) => (filters.push((r) => String(r[k] ?? '') < v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    insert: (p: Row | Row[]) => ((action = 'insert'), (payload = p), q),
    update: (p: Row) => ((action = 'update'), (payload = p), q),
    delete: () => ((action = 'delete'), q),
    single: () => ((one = 'single'), q),
    maybeSingle: () => ((one = 'maybe'), q),
    then: (resolve: (v: { data: unknown; error: null }) => void) => {
      const match = (r: Row) => filters.every((f) => f(r));
      let data: Row[] = [];
      if (action === 'select') data = rows.filter(match).slice(0, limit);
      if (action === 'insert') {
        data = ([] as Row[]).concat(payload!).map((r) => ({ id: `id-${++ids}`, created_at: new Date().toISOString(), ...r }));
        rows.push(...data);
      }
      if (action === 'update') {
        data = rows.filter(match);
        data.forEach((r) => Object.assign(r, payload));
      }
      if (action === 'delete') tables[table] = rows.filter((r) => !match(r));
      resolve({ data: one ? data[0] ?? null : data, error: null });
    },
  };
  return q;
}

const agents: Record<string, (content: string) => unknown> = {};
const calls: string[] = [];

vi.mock('./http.js', async (original) => ({
  ...(await original<typeof import('./http.js')>()),
  admin: () => ({ from }),
  requireUser: async () => 'u1',
  walletTotal: async () => (tables.ssx_ledger ?? []).reduce((a, r) => a + (r.delta as number), 0),
  levelFields: async () => ({ level: 1, level_progress: 0, leveled_up: false }),
  // every row in the fake ledger is "today"
  todayEarnings: async () => {
    const rows = (tables.ssx_ledger ?? []).filter((r) => (r.delta as number) > 0);
    return {
      earned: rows.reduce((a, r) => a + (r.delta as number), 0),
      dumps: new Set(rows.filter((r) => r.reason !== 'mission_completed' && r.dump_id).map((r) => r.dump_id)).size,
    };
  },
}));
vi.mock('./llm.js', async (original) => ({
  ...(await original<typeof import('./llm.js')>()),
  runAgent: async (agent: string, _schema: unknown, content: string) => {
    calls.push(agent);
    const out = agents[agent]?.(content);
    if (out instanceof Error) throw out;
    if (out === undefined) throw new Error(`no script for ${agent}`);
    return out;
  },
}));

const { default: handler } = await import('../dump.js');

async function dump(body: Row) {
  const out: { status: number; json: Row } = { status: 0, json: {} };
  const res = {
    status(c: number) {
      out.status = c;
      return res;
    },
    json(j: Row) {
      out.json = j;
      return res;
    },
  };
  await handler({ method: 'POST', body } as unknown as VercelRequest, res as unknown as VercelResponse);
  return out;
}

const part = (signals: Row | null = { real: true, new: 2, specific: 2, reflective: 1, plan: false, heavy: false, risk: false }) => ({
  label: 'dump',
  content: 'x',
  ambiguous: false,
  signals,
  box_object: null,
  command_detail: null,
});

beforeEach(() => {
  ids = 0;
  calls.length = 0;
  for (const k of Object.keys(agents)) delete agents[k];
  tables = {
    ssx_dumps: [],
    ssx_dump_parts: [],
    ssx_ledger: [],
    ssx_memory: [{ id: 'mem1', user_id: 'u1', block: 'current_situation', title: 'apartment hunting', body: 'looking in brooklyn', source_dump_ids: [], edited_by_player: false }],
    ssx_missions: [
      { id: 'place', user_id: 'u1', title: 'find a place', kind: 'main', status: 'open', parent_id: null, tier: 'large', universal: false, sort: 0, notes: [] },
    ],
    ssx_profiles: [{ user_id: 'u1', location: null }],
  };
});

describe('/api/dump v2', () => {
  it('bushwick: a note on find a place and a places memory, with no plan', async () => {
    agents.sorter = () => ({
      parts: [part()],
      route: [
        { agent: 'memory', reason: 'a place they liked' },
        { agent: 'missions', reason: 'touches find a place' },
      ],
      place: null,
      event: null,
      response: 'distance to the L is a daily cost — price it in minutes.',
    });
    agents.memory = () => ({ edits: [{ op: 'add', ref: null, refs: null, block: 'places', title: 'bushwick', body: 'liked a room there, far from the L' }] });
    agents.missions = (content) => {
      expect(content).toContain('"title":"find a place"');
      return { edits: [{ op: 'note', ref: 'm1', refs: null, title: null, text: 'bushwick: liked it, far from the L', tier: null, due_date: null, subs: null, items: null }] };
    };

    const r = await dump({ text: "checked out a room in Bushwick, liked it but it's far from the L", tz_offset_min: -300 });
    expect(r.status).toBe(200);
    expect(calls.sort()).toEqual(['memory', 'missions', 'sorter']);

    const place = tables.ssx_missions.find((m) => m.id === 'place')!;
    expect((place.notes as Row[]).map((n) => n.text)).toEqual(['bushwick: liked it, far from the L']);
    expect(tables.ssx_memory.find((m) => m.block === 'places')).toMatchObject({ title: 'bushwick', source_dump_ids: [tables.ssx_dumps[0].id] });

    const saved = tables.ssx_dumps[0];
    expect(saved.response).toBe('distance to the L is a daily cost, price it in minutes.');
    expect((saved.route as Row).ran).toEqual(['memory', 'missions']);
    expect(tables.ssx_profiles[0].location).toBeNull();
    expect((r.json.receipt as Row[]).filter((l) => l.kind === 'mission').map((l) => l.text)).toEqual(['mission updated: find a place']);
    expect(r.json.cubes_awarded).toBeGreaterThan(0);
    // 03y3: the short response comes back for the input box
    expect(r.json.response).toBe('distance to the L is a daily cost, price it in minutes.');
    // the universal warm-ups were seeded on the way
    expect(tables.ssx_missions.filter((m) => m.universal).map((m) => m.title)).toEqual([
      'get out of bed',
      'brush teeth',
      'drink water',
      'take 3 deep breaths',
      'make your bed',
    ]);
  });

  it('shibuya with gps: cubes, a location with the bonus, memory edits, a stored response', async () => {
    agents.sorter = () => ({
      parts: [part({ real: true, new: 3, specific: 3, reflective: 0, plan: false, heavy: false, risk: false })],
      route: [
        { agent: 'memory', reason: 'new situation and a new possession' },
        { agent: 'locator', reason: 'says where they are staying' },
        { agent: 'visual', reason: 'photo of the room' },
        { agent: 'calendar', reason: 'a stay with a date' },
      ],
      place: 'shibuya inn, tokyo',
      event: { what: 'staying at shibuya inn', date: '2026-12-03', when_text: 'now' },
      response: 'you bought shoes on a trip. what is the budget for the rest of it?',
    });
    agents.memory = () => ({
      edits: [
        { op: 'update', ref: 'e1', refs: null, block: 'current_situation', title: 'traveling in japan', body: 'staying at shibuya inn, tokyo' },
        { op: 'add', ref: null, refs: null, block: 'possessions', title: 'air max 12s', body: 'just bought a new pair' },
      ],
    });
    agents.locator = () => ({ city: 'Tokyo', lat: 35.66, lng: 139.7, confident: true });

    const r = await dump({
      text: "I'm in Japan staying at Shibuya Inn and I just bought a new pair of Air Max 12s",
      gps: { lat: 35.6595, lng: 139.7005 },
      tz_offset_min: 540,
    });
    expect(r.status).toBe(200);
    expect(calls.sort()).toEqual(['locator', 'memory', 'sorter']);
    expect(tables.ssx_profiles[0].location).toMatchObject({ lat: 35.6595, lng: 139.7005, city: 'tokyo', source: 'gps' });
    expect(tables.ssx_memory.map((m) => [m.block, m.title])).toEqual([
      ['current_situation', 'traveling in japan'],
      ['possessions', 'air max 12s'],
    ]);
    expect(tables.ssx_ledger.some((l) => l.reason === 'gps_location' && l.delta === 3)).toBe(true);
    expect(tables.ssx_dumps[0].response).toBe('you bought shoes on a trip. what is the budget for the rest of it?');
    expect((tables.ssx_dumps[0].route as Row).event).toMatchObject({ date: '2026-12-03' });

    // a second gps input the same day earns no second bonus
    agents.sorter = () => ({ parts: [part()], route: [], place: null, event: null, response: 'ok.' });
    agents.memory = () => ({ edits: [] });
    await dump({ text: 'walked to the shrine near the hostel this morning, quiet', gps: { lat: 35.67, lng: 139.7 }, tz_offset_min: 540 });
    expect(tables.ssx_ledger.filter((l) => l.reason === 'gps_location')).toHaveLength(1);
    expect(calls.filter((c) => c === 'locator')).toHaveLength(1); // close to the last fix: city kept, no call
  });

  it('spam: no agent call, no response, no reward', async () => {
    const r = await dump({ text: 'qwertyuiop' });
    expect(calls).toEqual([]);
    expect(r.json.cubes_awarded).toBe(0);
    expect(tables.ssx_dumps[0].response ?? null).toBeNull();
    expect(tables.ssx_ledger).toEqual([]);
  });

  it('a failing agent is skipped; the rest still apply', async () => {
    agents.sorter = () => ({
      parts: [part()],
      route: [{ agent: 'missions', reason: 'a step done' }],
      place: null,
      event: null,
      response: 'next: book the viewing.',
    });
    agents.memory = () => new Error('model down');
    agents.missions = () => ({ edits: [{ op: 'done', ref: 'm1', refs: null, title: null, text: null, tier: null, due_date: null, subs: null, items: null }] });

    const r = await dump({ text: 'signed the lease today, found a place finally after weeks' });
    expect(r.status).toBe(200);
    expect(calls).toContain('memory'); // routed for every real input
    expect((tables.ssx_dumps[0].route as Row).results).toMatchObject({ memory: 'failed' });
    expect(tables.ssx_missions.find((m) => m.id === 'place')!.status).toBe('done');
    expect(tables.ssx_ledger.some((l) => l.reason === 'mission_completed' && l.delta === 100)).toBe(true);
    expect((r.json.receipt as Row[]).map((l) => l.text)).toContain('mission done: find a place');
    // 03y3: it says so, and [ try again ] runs only the memory agent
    expect((tables.ssx_dumps[0].route as Row).failed).toEqual(['memory']);
    expect((r.json.receipt as Row[]).map((l) => l.text)).toContain('saved, but not read yet. try again from input history.');
    calls.length = 0;
    agents.memory = () => ({ edits: [{ op: 'add', ref: null, refs: null, block: 'places', title: 'new lease', body: 'signed it' }] });
    const again = await dump({ action: 'retry', dump_id: tables.ssx_dumps[0].id });
    expect(again.status).toBe(200);
    expect(calls).toEqual(['memory']);
    expect(tables.ssx_memory.some((m) => m.title === 'new lease')).toBe(true);
    expect((tables.ssx_dumps[0].route as Row).failed).toBeUndefined();
    expect((tables.ssx_dumps[0].route as Row).results).toMatchObject({ missions: { done: ['find a place +100'] } });
    // the mission was paid once
    expect(tables.ssx_ledger.filter((l) => l.reason === 'mission_completed')).toHaveLength(1);
    expect(again.json.cubes_awarded).toBe(0);
  });

  it('the sorter failing still saves the dump and pays the base reward', async () => {
    agents.sorter = () => new Error('bad json');
    const r = await dump({ text: 'long day, did laundry and called my mom' });
    expect(r.status).toBe(200);
    expect(calls).toEqual(['sorter']);
    expect(tables.ssx_dump_parts[0].agent_version).toBe('fallback');
    expect(tables.ssx_dumps[0].route).toMatchObject({ fallback: true, failed: ['sorter'] });
    expect(r.json.cubes_awarded).toBeGreaterThan(0);
    // 03y3: never a blank: the receipt says it was saved but not read
    expect((r.json.receipt as Row[]).map((l) => l.text)).toContain('saved, but not read yet. try again from input history.');

    // [ try again ]: the whole read runs, the parts are replaced, the input is not paid twice
    const paid = tables.ssx_ledger.length;
    agents.sorter = () => ({ parts: [part()], route: [], place: null, event: null, response: 'call her again sunday.' });
    agents.memory = () => ({ edits: [] });
    const again = await dump({ action: 'retry', dump_id: tables.ssx_dumps[0].id });
    expect(again.status).toBe(200);
    expect(again.json.response).toBe('call her again sunday.');
    expect(tables.ssx_dump_parts.map((x) => x.agent_version)).not.toContain('fallback');
    expect(tables.ssx_ledger).toHaveLength(paid);
    expect((tables.ssx_dumps[0].route as Row).retries).toBe(1);
    // and once read, there is nothing to try again
    expect((await dump({ action: 'retry', dump_id: tables.ssx_dumps[0].id })).status).toBe(400);
  });

  it('a command gets a response too (the dec 9 couch had none)', async () => {
    agents.sorter = () => ({
      parts: [{ label: 'space_edit', content: 'I want a big luxurious couch in my space', ambiguous: true, signals: null, box_object: null, command_detail: 'add a big luxurious couch' }],
      route: [],
      place: null,
      event: null,
      response: null,
    });
    const r = await dump({ text: 'I want a big luxurious couch in my space' });
    expect(r.json.response).toBe('to add it now: hold the room, tap a floor tile, then [ + add object ].');
    expect(tables.ssx_dumps[0].response).toBe(r.json.response);
  });

  it('a future phrase never stores a past date (in 6 weeks, said 2026-12-06)', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T12:00:00Z'), toFake: ['Date'] });
    try {
      agents.sorter = () => ({
        parts: [part()],
        route: [{ agent: 'calendar', reason: 'a dated target' }],
        place: null,
        event: { what: 'reach 80 job applications', date: '2026-01-17', when_text: 'in 6 weeks' },
        response: 'about 2 a day.',
      });
      agents.memory = () => ({ edits: [] });
      await dump({ text: 'I gotta reach 80 job applications in 6 weeks', tz_offset_min: -300 });
      expect((tables.ssx_dumps[0].route as Row).event).toMatchObject({ date: '2027-01-17' });
    } finally {
      vi.useRealTimers();
    }
  });
});
