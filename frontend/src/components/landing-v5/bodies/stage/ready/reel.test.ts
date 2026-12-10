import { describe, expect, it } from 'vitest';
import { FADE, REEL_LENGTH, SCROLL_CURVE, SHOTS, bezier, glide, moveTime, reelAt } from './reel';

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
    expect(reelAt(second + 0.01).moving).toBeCloseTo(0.01);
    expect(reelAt(second + SHOTS[1].move + 0.2)).toMatchObject({ shot: 1, moving: -1, fade: 1 });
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

describe('the reel’s scroll', () => {
  it('draws the curve CSS draws', () => {
    const linear = bezier([0, 0, 1, 1]);
    for (const x of [0.1, 0.5, 0.9]) expect(linear(x)).toBeCloseTo(x, 5);
    // Points on the curve's own parametric form land on it.
    const [x1, y1, x2, y2] = SCROLL_CURVE;
    const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
    const curve = bezier(SCROLL_CURVE);
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) expect(curve(at(x1, x2, t))).toBeCloseTo(at(y1, y2, t), 5);
    expect(curve(0)).toBe(0);
    expect(curve(1)).toBe(1);
  });

  it('takes longer for a longer way, within the shot’s budget', () => {
    expect(moveTime(30, 0.8)).toBeLessThan(0.5);
    expect(moveTime(120, 0.8)).toBeLessThan(moveTime(400, 0.8));
    expect(moveTime(5000, 0.8)).toBe(0.8);
    expect(moveTime(-300, 0.8)).toBe(moveTime(300, 0.8));
  });

  it('starts and lands at rest, and gets there inside its time', () => {
    const d = 400;
    const t = moveTime(d, 0.9);
    const step = 1 / 120;
    const speed = (s: number) => (glide(s + step, d, 0.9) - glide(s, d, 0.9)) * d / step;
    expect(speed(0)).toBeLessThan(80);
    expect(speed(t - step)).toBeLessThan(40);
    expect(glide(t, d, 0.9)).toBe(1);
    // Its fastest is under twice its average speed: no lurch.
    let peak = 0;
    for (let s = 0; s < t; s += step) peak = Math.max(peak, speed(s));
    expect(peak).toBeLessThan(1.9 * (d / t));
  });
});
