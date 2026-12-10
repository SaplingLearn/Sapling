import { describe, expect, it } from 'vitest';
import { COPY_LEAVE_TAU, COPY_RETURN_TAU, followCopy } from './hooks';

describe('followCopy', () => {
  it('starts where the scroll is', () => {
    expect(followCopy(0, 1, Infinity, 0)).toBe(1);
  });

  it('keeps up on the way out and eases on the way back', () => {
    const out = followCopy(0, 1, 1 / 60, 0);
    const back = 1 - followCopy(1, 0, 1 / 60, 0);
    expect(out).toBeGreaterThan(back * 3);
    expect(COPY_RETURN_TAU[0]).toBeGreaterThan(COPY_LEAVE_TAU);
  });

  it('brings the copy back within about a second, the hint after it', () => {
    let copy = 1;
    let hint = 1;
    for (let t = 0; t < 1; t += 1 / 60) {
      copy = followCopy(copy, 0, 1 / 60, 0);
      hint = followCopy(hint, 0, 1 / 60, 1);
      if (t < 0.2) expect(hint).toBeGreaterThan(copy);
    }
    expect(copy).toBeLessThan(0.02);
    expect(hint).toBeLessThan(0.06);
  });
});
