import { describe, expect, it } from 'vitest';
import { buildReceipt, checkReceipt, localDay, missionDoneReceipt } from './receipt.js';

describe('receipt (03a)', () => {
  it('never shows insights or notes, even when the data has them', () => {
    const lines = buildReceipt({
      parts: [{ label: 'dump', content: 'went for a run' }],
      cubes: 6,
      insights: 2,
      notes: ['a note'],
    });
    expect(lines.some((l) => l.kind === 'note' || /insight/.test(l.text))).toBe(false);
    expect(lines.find((l) => l.kind === 'cubes')?.cubes).toBe(6);
  });

  it('tags mission lines so the overlay can show them', () => {
    const lines = buildReceipt({
      parts: [{ label: 'dump', content: 'x' }],
      cubes: 3,
      missionsCreated: [{ title: 'find a job', steps: 2 }],
      missionsUpdated: [{ title: 'gym' }],
      missionsDone: [{ title: 'water', cubes: 5 }],
    });
    expect(lines.filter((l) => l.kind === 'mission').map((l) => l.text)).toEqual([
      '+1 mission: find a job',
      'mission updated: gym',
      'mission done: water',
    ]);
    expect(missionDoneReceipt('water', 5, false).some((l) => l.kind === 'mission')).toBe(true);
  });

  it('03b lines: dailies and retirements show, memory, today and location stay off the overlay', () => {
    const lines = buildReceipt({
      parts: [{ label: 'dump', content: 'x' }],
      cubes: 4,
      missionsDone: [{ title: 'drink water', cubes: 5, kind: 'daily' }],
      dailiesAdded: [{ title: 'apply to 2 jobs' }],
      missionsRetired: [{ title: 'join a gym' }],
      todayUpdated: 3,
      memoryEdits: 2,
      location: { city: 'tokyo', cubes: 3 },
    });
    expect(lines.filter((l) => l.kind === 'mission').map((l) => l.text)).toEqual([
      '+1 daily: apply to 2 jobs',
      'daily done: drink water',
      'mission retired: join a gym',
    ]);
    expect(lines.filter((l) => l.kind === 'line').map((l) => l.text)).toEqual(['today: 3 items', 'memory: 2 edits', 'location: tokyo']);
    expect(checkReceipt([{ title: 'a', cubes: 10 }, { title: 'b', cubes: 100 }], true).map((l) => l.text)).toEqual([
      '[ receipt ]',
      'mission done: a',
      '+10 cubes',
      'mission done: b',
      '+100 cubes',
      'daily cap reached',
    ]);
    expect(localDay(new Date('2026-12-03T03:00:00Z'), -300)).toBe('2026-12-02');
  });

  it('spam is a single ...', () => {
    expect(buildReceipt({ parts: [{ label: 'spam', content: 'asdf' }], cubes: 0 })).toEqual([{ kind: 'spam', text: '...' }]);
  });
});
