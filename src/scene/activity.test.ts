import { describe, expect, it } from 'vitest';
import { AWAKE_MS, isAwake, pressDown, pressedAvatar, pressedObject, pressLevel, pressUp, pulseStep, wake } from './activity';

describe('press feedback (03p)', () => {
  it('shows at once, fades after a tap, drops after a drag', () => {
    pressDown({ kind: 'avatar' }, 1000);
    expect(pressedAvatar(1000)).toBe(1);
    expect(pressedObject('x', 1000)).toBe(0);
    pressUp(true, 2000);
    expect(pressLevel(2090)).toBeCloseTo(0.5);
    expect(pressLevel(2200)).toBe(0);

    pressDown({ kind: 'object', id: 'x', tiles: [[1, 1]] }, 3000);
    expect(pressedObject('x', 3000)).toBe(1);
    pressUp(false, 3010);
    expect(pressLevel(3010)).toBe(0);
  });
});

describe('pulses rest when the room is still (03p)', () => {
  it('follows the wave while awake, then settles and stops asking for frames', () => {
    const t0 = 100000;
    wake(t0);
    expect(isAwake(t0 + AWAKE_MS - 1)).toBe(true);
    let v = 0.5;
    let moving = true;
    for (let t = t0; t < t0 + AWAKE_MS; t += 16) ({ value: v, moving } = pulseStep(v, t, 2.4, 0.016));
    expect(moving).toBe(true);
    let frames = 0;
    for (let t = t0 + AWAKE_MS; moving && frames < 600; t += 16, frames++) ({ value: v, moving } = pulseStep(v, t, 2.4, 0.016));
    expect(moving).toBe(false);
    expect(v).toBe(0.5);
    expect(frames).toBeLessThan(120); // under 2 s of easing
  });
});
