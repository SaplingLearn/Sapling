import { describe, expect, it } from 'vitest';
import { FADE, REEL_LENGTH, SHOTS, reelAt } from './reel';

describe('the recording’s reel', () => {
  it('fades in at the top of the page and out at the end', () => {
    expect(reelAt(0)).toMatchObject({ shot: 0, fade: 0 });
    expect(reelAt(FADE)).toMatchObject({ shot: 0, fade: 1 });
    expect(reelAt(REEL_LENGTH - 1e-6).fade).toBeLessThan(0.01);
    expect(reelAt(REEL_LENGTH - 1e-6).shot).toBe(SHOTS.length - 1);
  });

  it('moves, then holds, each shot in turn', () => {
    const second = FADE + SHOTS[0].hold;
    expect(reelAt(second + 0.01)).toMatchObject({ shot: 1, into: -1 });
    expect(reelAt(second + SHOTS[1].move + 0.2)).toMatchObject({ shot: 1, travel: 1, fade: 1 });
    expect(reelAt(second + SHOTS[1].move + 0.2).into).toBeCloseTo(0.2);
  });

  it('wraps', () => {
    expect(reelAt(REEL_LENGTH + 1)).toEqual(reelAt(1));
  });

  it('does every act inside its shot’s hold', () => {
    for (const shot of SHOTS) for (const act of shot.acts ?? []) expect(act.at).toBeLessThan(shot.hold);
  });
});

describe('the reel’s pace', () => {
  it('gets through the whole guide in about 14 seconds', () => {
    expect(REEL_LENGTH).toBeGreaterThan(12);
    expect(REEL_LENGTH).toBeLessThan(16);
  });
});
