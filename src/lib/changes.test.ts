import { describe, expect, it } from 'vitest';
import { blockName, changesFrom } from './changes';

describe('changesFrom (input history, 03c)', () => {
  it('lists memory edits, the receipt mission lines and a new location', () => {
    const route = {
      results: {
        memory: {
          edits: [
            { op: 'add', block: 'about', title: 'lives in philly' },
            { op: 'update', block: 'current_situation', title: 'looking for a room' },
            { op: 'retire', block: 'places', title: 'old apartment' },
          ],
        },
        missions: { lines: ['+ mission: find a place', 'done: call the landlord +20'], edits: ['create "find a place"'] },
        locator: { city: 'philadelphia' },
      },
    };
    expect(changesFrom(route)).toEqual([
      '+ about you: lives in philly',
      '~ current situation: looking for a room',
      '- places: old apartment',
      '+ mission: find a place',
      'done: call the landlord +20',
      'location: philadelphia',
    ]);
  });

  it('falls back to the agent log for inputs from before the receipt lines were kept', () => {
    const route = { results: { missions: { edits: ['note "find a place"'], done: ['drink water +5'] } } };
    expect(changesFrom(route)).toEqual(['note find a place', 'done: drink water +5']);
  });

  it('skips failed agents and empty routes', () => {
    expect(changesFrom({ results: { memory: 'failed', missions: 'failed', locator: 'failed' } })).toEqual([]);
    expect(changesFrom({ fallback: true })).toEqual([]);
    expect(changesFrom(null)).toEqual([]);
  });

  it('names blocks for people', () => {
    expect(blockName('about')).toBe('about you');
    expect(blockName('current_situation')).toBe('current situation');
    expect(blockName('possessions')).toBe('possessions');
  });
});
