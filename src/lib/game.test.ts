import { describe, expect, it } from 'vitest';
import type { Game, MemoryEntry, Mission } from './data';
import { applyMemoryEdit, applyMissionEdit, markChecked, mergeGame, reuse, undoMemoryEdit, unmarkChecked } from './game';

const mission = (id: string, o: Partial<Mission> = {}): Mission => ({
  id,
  title: id,
  kind: 'main',
  status: 'open',
  parent_id: null,
  tier: null,
  universal: false,
  sort: 0,
  notes: [],
  next_steps: [],
  source_dump_id: null,
  created_at: '2026-12-01T09:00:00Z',
  completed_at: null,
  ...o,
});
const entry = (id: string, o: Partial<MemoryEntry> = {}): MemoryEntry => ({ id, block: 'about', title: id, body: '', edited_by_player: false, created_at: '2026-12-01T09:00:00Z', ...o });
const game = (o: Partial<Game> = {}) => ({ wallet: 10, lifetime: 10, missions: [], checkedToday: [], memory: [], ...o }) as unknown as Game;

describe('reloading a part (03p)', () => {
  it('keeps unchanged rows as the same objects', () => {
    const a = mission('a');
    const b = mission('b');
    const next = reuse([a, b], [{ ...a }, { ...b, title: 'new' }]);
    expect(next[0]).toBe(a);
    expect(next[1]).not.toBe(b);
    expect(next[1].title).toBe('new');
  });

  it('returns the game itself when nothing changed', () => {
    const g = game({ missions: [mission('a')] });
    expect(mergeGame(g, { missions: [mission('a')], wallet: 10 })).toBe(g);
    const moved = mergeGame(g, { wallet: 12 });
    expect(moved).not.toBe(g);
    expect(moved.missions).toBe(g.missions); // the untouched part is the same array
  });
});

describe('a mission check shows at once (03p)', () => {
  it('ticks a daily for today, and takes it back', () => {
    const d = mission('d', { kind: 'daily' });
    const g = game({ missions: [d] });
    const on = markChecked(g, d);
    expect(on.checkedToday).toEqual(['d']);
    expect(unmarkChecked(on, d).checkedToday).toEqual([]);
  });

  it('marks anything else done, and puts it back as it was', () => {
    const m = mission('m', { kind: 'today' });
    const g = game({ missions: [m] });
    const on = markChecked(g, m, new Date('2026-12-06T10:00:00Z'));
    expect(on.missions[0]).toMatchObject({ status: 'done', completed_at: '2026-12-06T10:00:00.000Z' });
    expect(unmarkChecked(on, m).missions[0]).toBe(m);
  });
});

describe('mission edits, as the server makes them (03p)', () => {
  const g = game({
    missions: [
      mission('main', { sort: 0 }),
      mission('main2', { sort: 1 }),
      mission('sub', { kind: 'sub', parent_id: 'main' }),
      mission('d', { kind: 'daily', sort: 3 }),
    ],
  });

  it('adds with a temporary id at the end of its list', () => {
    const next = applyMissionEdit(g, { action: 'add', kind: 'daily', title: '  stretch  ' }, new Date(5));
    expect(next.missions[0]).toMatchObject({ id: 'temp-5', title: 'stretch', kind: 'daily', tier: 'tiny', sort: 4, status: 'open' });
  });

  it('renames with the same cleaning as the server', () => {
    const next = applyMissionEdit(g, { action: 'rename', mission_id: 'main', title: 'ship it — now' });
    expect(next.missions[0].title).toBe('ship it, now');
  });

  it('moves within its list', () => {
    const next = applyMissionEdit(g, { action: 'move', mission_id: 'main2', dir: 'up' });
    expect(next.missions.find((m) => m.id === 'main2')!.sort).toBe(0);
    expect(next.missions.find((m) => m.id === 'main')!.sort).toBe(1);
  });

  it('removes a main with its open subs', () => {
    const next = applyMissionEdit(g, { action: 'remove', mission_id: 'main' });
    expect(next.missions.filter((m) => m.status === 'dropped').map((m) => m.id)).toEqual(['main', 'sub']);
  });
});

describe('memory edits (03p)', () => {
  const g = game({ memory: [entry('a', { created_at: '2026-12-01T00:00:00Z' }), entry('b', { created_at: '2026-12-02T00:00:00Z' })] });

  it('adds, updates and removes at once, and each can be undone', () => {
    const added = applyMemoryEdit(g, { action: 'add', block: 'work', title: 'x', body: '' }, 'temp-1');
    expect(added.memory.at(-1)).toMatchObject({ id: 'temp-1', block: 'work', edited_by_player: true });
    expect(undoMemoryEdit(added, { action: 'add', block: 'work', title: 'x', body: '' }, undefined, 'temp-1').memory).toHaveLength(2);

    const before = g.memory[0];
    const updated = applyMemoryEdit(g, { action: 'update', id: 'a', title: 'new', body: 'b' }, 'temp-2');
    expect(updated.memory[0]).toMatchObject({ title: 'new', body: 'b', edited_by_player: true });
    expect(undoMemoryEdit(updated, { action: 'update', id: 'a', title: 'new', body: 'b' }, before, 'temp-2').memory[0]).toBe(before);

    const removed = applyMemoryEdit(g, { action: 'remove', id: 'a' }, 'temp-3');
    expect(removed.memory.map((m) => m.id)).toEqual(['b']);
    expect(undoMemoryEdit(removed, { action: 'remove', id: 'a' }, before, 'temp-3').memory.map((m) => m.id)).toEqual(['a', 'b']);
  });
});
