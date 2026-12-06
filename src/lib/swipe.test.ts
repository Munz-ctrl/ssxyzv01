import { describe, expect, it } from 'vitest';
import { isSwipeDown, SWIPE_PX } from './swipe';

describe('swipe down to close (03y)', () => {
  it('needs a quick, mostly vertical pull down', () => {
    expect(isSwipeDown(SWIPE_PX + 10, 5, 300)).toBe(true);
    expect(isSwipeDown(SWIPE_PX - 10, 0, 300)).toBe(false); // too short
    expect(isSwipeDown(-200, 0, 300)).toBe(false); // up
    expect(isSwipeDown(120, 100, 300)).toBe(false); // sideways
    expect(isSwipeDown(200, 0, 2000)).toBe(false); // a slow drag is a scroll
  });
});
