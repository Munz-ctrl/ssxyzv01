import { describe, expect, it } from 'vitest';
import { buildReceipt, missionDoneReceipt } from './receipt.js';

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

  it('spam is a single ...', () => {
    expect(buildReceipt({ parts: [{ label: 'spam', content: 'asdf' }], cubes: 0 })).toEqual([{ kind: 'spam', text: '...' }]);
  });
});
