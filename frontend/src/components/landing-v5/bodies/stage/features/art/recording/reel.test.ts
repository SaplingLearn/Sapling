import { describe, expect, it } from 'vitest';
import { FADE, reelOf } from './reel';

describe('reelOf', () => {
  const reel = reelOf([
    { to: null, move: 0, hold: 1 },
    { to: '#a', move: 0.5, hold: 2, acts: [{ at: 0.2, call: 'x' }] },
  ]);

  it('lasts its shots and both fades', () => {
    expect(reel.length).toBeCloseTo(3.5 + 2 * FADE);
  });

  it('fades in on the first shot, moves, holds, then fades out', () => {
    expect(reel.at(0)).toMatchObject({ shot: 0, fade: 0 });
    expect(reel.at(FADE + 0.5)).toMatchObject({ shot: 0, fade: 1 });
    expect(reel.at(FADE + 0.5).into).toBeCloseTo(0.5);
    expect(reel.at(FADE + 1.25)).toMatchObject({ shot: 1, into: -1, fade: 1 });
    expect(reel.at(FADE + 1.25).moving).toBeCloseTo(0.25);
    expect(reel.at(FADE + 2)).toMatchObject({ shot: 1, moving: -1 });
    expect(reel.at(FADE + 2).into).toBeCloseTo(0.5);
    expect(reel.at(reel.length - FADE / 2).fade).toBeLessThan(1);
  });

  it('wraps', () => {
    expect(reel.at(reel.length + FADE + 0.5)).toMatchObject({ shot: 0 });
  });

  it('refuses no shots', () => {
    expect(() => reelOf([])).toThrow();
  });
});
