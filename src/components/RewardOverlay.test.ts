import { describe, expect, it } from 'vitest';
import { buildReceipt, levelUpLine } from '../../shared/receipt';
import { locationLine } from '../lib/data';
import { rewardFrom } from './RewardOverlay';

describe('rewardFrom', () => {
  it('keeps cubes, mission and level lines, nothing else', () => {
    const receipt = [
      ...buildReceipt({ parts: [{ label: 'dump', content: 'x' }], cubes: 12, missionsCreated: [{ title: 'gym', steps: 1 }] }),
      levelUpLine(3),
    ];
    const r = rewardFrom({ receipt, cubes_awarded: 12, wallet: 40 }, 1);
    expect(r).toEqual({ key: 1, kind: 'reward', cubes: 12, lines: ['+1 mission: gym', 'level up: lv 3'] });
  });

  it('spam and risk get their own kinds', () => {
    const spam = buildReceipt({ parts: [{ label: 'spam', content: 'aaa' }], cubes: 0 });
    expect(rewardFrom({ receipt: spam, cubes_awarded: 0, wallet: 0 }, 2).kind).toBe('spam');
    const risk = buildReceipt({ risk: true, parts: [], cubes: 0 });
    expect(rewardFrom({ receipt: risk, cubes_awarded: 0, wallet: 0 }, 3).kind).toBe('risk');
  });
});

describe('locationLine', () => {
  it('formats what 03b may store and leaves unknown empty', () => {
    expect(locationLine(null)).toBe('');
    expect(locationLine({ lat: 35.6595, lng: 139.7005, city: 'Tokyo' })).toBe('35.66, 139.70 tokyo');
    expect(locationLine({ city: 'Shibuya' })).toBe('shibuya');
    expect(locationLine('Brooklyn, NY')).toBe('brooklyn, ny');
    expect(locationLine(42)).toBe('');
  });
});
