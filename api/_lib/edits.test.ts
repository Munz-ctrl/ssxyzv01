import { describe, expect, it } from 'vitest';
import type { MissionRow } from './accountant.js';
import { cleanTitle, moveSorts, siblings } from './edits.js';
import { planMissions, type MissionEdit } from './missions.js';
import { loadDailies } from './rules.js';

const row = (id: string, over: Partial<MissionRow> = {}): MissionRow => ({
  id,
  title: id,
  kind: 'main',
  status: 'open',
  parent_id: null,
  tier: null,
  universal: false,
  sort: 0,
  notes: [],
  ...over,
});

describe('player mission edits (03c)', () => {
  const rows = [
    row('a', { sort: 0 }),
    row('b', { sort: 1 }),
    row('c', { sort: 2 }),
    row('gone', { sort: 3, status: 'dropped' }),
    row('s1', { kind: 'sub', parent_id: 'a', sort: 0 }),
    row('s2', { kind: 'sub', parent_id: 'a', sort: 1 }),
    row('x1', { kind: 'sub', parent_id: 'b', sort: 0 }),
    row('d', { kind: 'daily', sort: 0 }),
  ];

  it('siblings: same kind, same main for subs, open only', () => {
    expect(siblings(rows, rows[1]).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(siblings(rows, rows[4]).map((r) => r.id)).toEqual(['s1', 's2']);
  });

  it('moves one place and renumbers only what changed', () => {
    expect(moveSorts(rows, rows[2], 'up')).toEqual([
      { id: 'c', sort: 1 },
      { id: 'b', sort: 2 },
    ]);
    expect(moveSorts(rows, rows[5], 'up')).toEqual([
      { id: 's2', sort: 0 },
      { id: 's1', sort: 1 },
    ]);
  });

  it('does nothing past the ends', () => {
    expect(moveSorts(rows, rows[0], 'up')).toEqual([]);
    expect(moveSorts(rows, rows[2], 'down')).toEqual([]);
    expect(moveSorts(rows, rows[6], 'down')).toEqual([]);
  });

  it('fixes duplicate sorts while moving', () => {
    const flat = [row('p', { sort: 0, created_at: '1' } as Partial<MissionRow>), row('q', { sort: 0, created_at: '2' } as Partial<MissionRow>), row('r', { sort: 0, created_at: '3' } as Partial<MissionRow>)];
    expect(moveSorts(flat, flat[2], 'up')).toEqual([
      { id: 'r', sort: 1 },
      { id: 'q', sort: 2 },
    ]);
  });

  it('cleans titles: no em dashes, trimmed, capped', () => {
    expect(cleanTitle('  run — then  stretch ')).toBe('run, then stretch');
    expect(cleanTitle('x'.repeat(200))).toHaveLength(90);
    expect(cleanTitle(42)).toBe('');
  });
});

describe('set_tier (03c): the agent sizes missions the player added', () => {
  const limits = loadDailies();
  const now = new Date('2026-12-05T15:00:00Z');
  const opts = { dumpId: 'dump-1', today: '2026-12-05', now, limits };
  const edit = (over: Partial<MissionEdit>): MissionEdit => ({
    op: 'set_tier',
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
  const rows = [row('mine', { title: 'learn piano' }), row('sized', { title: 'move out', tier: 'large' }), row('w', { kind: 'daily', title: 'walk', tier: null })];

  it('sizes an unsized main once', () => {
    const plan = planMissions(rows, [edit({ ref: 'm1', tier: 'medium' }), edit({ ref: 'm1', tier: 'large' })], opts);
    expect(plan.tiers).toEqual([{ id: 'mine', tier: 'medium' }]);
  });

  it('leaves sized missions and dailies alone', () => {
    const plan = planMissions(rows, [edit({ ref: 'm2', tier: 'small' }), edit({ ref: 'm3', tier: 'small' })], opts);
    expect(plan.tiers).toEqual([]);
  });
});
