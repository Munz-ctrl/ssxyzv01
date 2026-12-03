import { describe, expect, it } from 'vitest';
import type { MissionRow } from './accountant.js';
import { nextLocation, readGps } from './locator.js';
import { planMemory, type MemoryEdit, type MemoryRow } from './memory.js';
import { missionsContext, planMissions, type MissionEdit } from './missions.js';
import { loadDailies } from './rules.js';

const limits = loadDailies();
const now = new Date('2026-12-03T15:00:00Z');
const opts = { dumpId: 'dump-1', today: '2026-12-03', now, limits };

const mission = (id: string, over: Partial<MissionRow> = {}): MissionRow => ({
  id,
  title: id,
  kind: 'main',
  status: 'open',
  parent_id: null,
  tier: 'large',
  universal: false,
  sort: 0,
  notes: [],
  ...over,
});
const medit = (over: Partial<MissionEdit>): MissionEdit => ({
  op: 'note',
  ref: null,
  refs: null,
  title: null,
  text: null,
  tier: null,
  due_date: null,
  subs: null,
  items: null,
  ...over,
});

describe('planMissions', () => {
  const rows = [
    mission('place', { title: 'find a place' }),
    mission('tour', { title: 'tour 3 rooms in brooklyn', kind: 'sub', parent_id: 'place', tier: 'small', sort: 0 }),
    mission('water', { title: 'drink water', kind: 'daily', universal: true, tier: 'tiny' }),
  ];

  it('shows the agent short refs, subs nested under their main', () => {
    const ctx = missionsContext(rows);
    expect(ctx.mains).toEqual([
      { ref: 'm1', title: 'find a place', tier: 'large', notes: [], subs: [{ ref: 'm2', title: 'tour 3 rooms in brooklyn', tier: 'small', notes: [] }] },
    ]);
    expect(ctx.dailies).toEqual([{ ref: 'm3', title: 'drink water', universal: true }]);
  });

  it('the bushwick dump: a note on find a place, no plan needed', () => {
    const plan = planMissions(rows, [medit({ op: 'note', ref: 'm1', text: 'bushwick: liked the room, far from the L' })], opts);
    expect(plan.notes).toEqual([{ id: 'place', notes: [{ text: 'bushwick: liked the room, far from the L', at: now.toISOString(), dump_id: 'dump-1' }] }]);
    expect(plan.receipt.updated).toEqual([{ title: 'find a place' }]);
    expect(plan.inserts).toEqual([]);
  });

  it('creates a main with its subs, and skips a duplicate main', () => {
    const plan = planMissions(
      rows,
      [
        medit({ op: 'create_main', title: 'find a job', tier: 'epic', subs: [{ title: 'update cv', tier: 'small' }, { title: 'apply to 80 jobs', tier: 'large' }] }),
        medit({ op: 'create_main', title: 'Find a place', tier: 'large' }),
      ],
      opts,
    );
    const main = plan.inserts.find((m) => m.kind === 'main')!;
    expect(main).toMatchObject({ title: 'find a job', tier: 'epic', next_steps: ['update cv', 'apply to 80 jobs'], source_dump_id: 'dump-1' });
    expect(plan.inserts.filter((m) => m.kind === 'sub').map((s) => [s.title, s.parent_id, s.sort])).toEqual([
      ['update cv', main.id, 0],
      ['apply to 80 jobs', main.id, 1],
    ]);
    expect(plan.receipt.created).toEqual([{ title: 'find a job', steps: 2 }]);
    expect(plan.skipped).toEqual(['create_main Find a place: duplicate main']);
  });

  it('keeps the limits: 3 custom dailies, 4 today items, universal warm-ups untouched', () => {
    const dailies = ['apply to 2 jobs', 'stretch', 'read 10 pages', 'journal'].map((title) => medit({ op: 'add_daily', title, tier: 'small' }));
    const plan = planMissions(
      rows,
      [
        ...dailies,
        medit({ op: 'retire', ref: 'm3' }),
        medit({ op: 'set_today', items: ['a', 'b', 'c', 'd', 'e'].map((t) => ({ title: `call ${t}`, tier: 'tiny', ref: 'm2' })) }),
        medit({ op: 'note', ref: 'm9', text: 'nowhere' }),
      ],
      opts,
    );
    expect(plan.inserts.filter((m) => m.kind === 'daily').map((m) => m.title)).toEqual(['apply to 2 jobs', 'stretch', 'read 10 pages']);
    const today = plan.inserts.filter((m) => m.kind === 'today');
    expect(today).toHaveLength(limits.today_max);
    expect(today.every((t) => t.parent_id === 'place' && t.due_date === '2026-12-03')).toBe(true);
    expect(plan.drops).toEqual([]);
    expect(plan.skipped).toEqual([
      'add_daily journal: already 3 custom dailies',
      'retire m3: universal warm-up',
      'note m9: unknown ref',
    ]);
  });

  it('done goes to the check, retire drops a main with its subs, reorder keeps every sub', () => {
    const more = [...rows, mission('call', { title: 'call landlord', kind: 'sub', parent_id: 'place', tier: 'tiny', sort: 1 })];
    const reorder = planMissions(more, [medit({ op: 'reorder_subs', ref: 'm1', refs: ['m4'] })], opts);
    expect(reorder.sorts).toEqual([
      { id: 'call', sort: 0 },
      { id: 'tour', sort: 1 },
    ]);
    const done = planMissions(more, [medit({ op: 'done', ref: 'm2' }), medit({ op: 'done', ref: 'm3' })], opts);
    expect(done.done).toEqual(['tour', 'water']);
    const retire = planMissions(more, [medit({ op: 'retire', ref: 'm1' })], opts);
    expect(retire.drops.sort()).toEqual(['call', 'place', 'tour']);
    expect(retire.receipt.retired).toEqual([{ title: 'find a place' }]);
  });
});

const row = (id: string, over: Partial<MemoryRow> = {}): MemoryRow => ({
  id,
  block: 'places',
  title: id,
  body: '',
  source_dump_ids: [],
  edited_by_player: false,
  ...over,
});
const edit = (over: Partial<MemoryEdit>): MemoryEdit => ({ op: 'add', ref: null, refs: null, block: null, title: null, body: null, ...over });

describe('planMemory', () => {
  it('the shibuya dump: current situation and possessions', () => {
    const plan = planMemory(
      [],
      [
        edit({ block: 'current_situation', title: 'traveling in japan', body: 'staying at shibuya inn, tokyo — dec 2026' }),
        edit({ block: 'possessions', title: 'air max 12s', body: 'just bought a new pair' }),
      ],
      ['dump-1'],
    );
    expect(plan.inserts).toEqual([
      { block: 'current_situation', title: 'traveling in japan', body: 'staying at shibuya inn, tokyo, dec 2026', source_dump_ids: ['dump-1'] },
      { block: 'possessions', title: 'air max 12s', body: 'just bought a new pair', source_dump_ids: ['dump-1'] },
    ]);
  });

  it('updates, merges and retires only what it was shown, never a player edit', () => {
    const rows = [
      row('a', { title: 'williamsburg', source_dump_ids: ['old'] }),
      row('b', { title: 'williamsburg again' }),
      row('c', { title: 'mine', edited_by_player: true }),
      row('d', { block: 'current_situation', title: 'in tokyo' }),
    ];
    const plan = planMemory(
      rows,
      [
        edit({ op: 'merge', refs: ['e1', 'e2'], title: 'williamsburg', body: 'loved it, near the L' }),
        edit({ op: 'update', ref: 'e3', title: 'not mine', body: 'x' }),
        edit({ op: 'retire', ref: 'e4' }),
        edit({ op: 'update', ref: 'e7', title: 'ghost' }),
        edit({ op: 'add', title: 'no block' }),
      ],
      ['dump-2'],
    );
    expect(plan.updates).toEqual([{ id: 'a', block: 'places', title: 'williamsburg', body: 'loved it, near the L', source_dump_ids: ['old', 'dump-2'] }]);
    expect(plan.deletes).toEqual(['b', 'd']);
    expect(plan.skipped).toEqual(['update e3: written by the player', 'update e7: unknown ref', 'add no block: no block or title']);
  });
});

describe('location', () => {
  const prev = { lat: 40.7, lng: -73.94, city: 'brooklyn', source: 'text' as const, at: '' };

  it('gps wins over text, a far named place does not lend its city', () => {
    expect(nextLocation({ prev, gps: { lat: 35.66, lng: 139.7 }, located: { city: 'tokyo', lat: 35.66, lng: 139.7 }, now })).toMatchObject({
      lat: 35.66,
      lng: 139.7,
      city: 'tokyo',
      source: 'gps',
    });
    expect(nextLocation({ prev, gps: { lat: 40.71, lng: -73.95 }, located: { city: 'tokyo', lat: 35.66, lng: 139.7 }, now })?.city).toBe('brooklyn');
    expect(nextLocation({ prev, gps: { lat: 51.5, lng: -0.12 }, located: null, now })?.city).toBeNull();
  });

  it('text alone needs a city; bad gps is ignored', () => {
    expect(nextLocation({ prev, gps: null, located: { city: 'tokyo', lat: null, lng: null }, now })).toMatchObject({ city: 'tokyo', source: 'text' });
    expect(nextLocation({ prev, gps: null, located: { city: null, lat: 1, lng: 2 }, now })).toBeNull();
    expect(readGps({ lat: 91, lng: 0 })).toBeNull();
    expect(readGps({ lat: '35', lng: 139 })).toBeNull();
    expect(readGps({ lat: 35.123456, lng: 139.7 })).toEqual({ lat: 35.12346, lng: 139.7 });
  });
});
