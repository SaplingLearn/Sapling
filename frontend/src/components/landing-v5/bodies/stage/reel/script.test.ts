import { describe, expect, it } from 'vitest';
import { DEMO_CLICKED, DEMO_PEEKED } from '@/lib/landing/dashboardDemo';
import { BEATS, PRESS, REEL_LENGTH, actsBetween, beatAt, glideCurve, hoverable, type Act } from './script';

const all = (): Act[] => actsBetween(0, REEL_LENGTH);
const starts = BEATS.map((_, i) => BEATS.slice(0, i).reduce((sum, b) => sum + b.move + b.hold, 0));

describe('the dashboard recording’s script', () => {
  it('runs 12 to 18 seconds', () => {
    expect(REEL_LENGTH).toBeGreaterThanOrEqual(12);
    expect(REEL_LENGTH).toBeLessThanOrEqual(18);
  });

  it('starts and ends at rest, so the loop has no seam', () => {
    expect(BEATS[0].to.kind).toBe('rest');
    expect(BEATS[0].move).toBe(0);
    expect(BEATS[BEATS.length - 1].to.kind).toBe('rest');
  });

  it('clicks Recursion, reads its card, closes it, then peeks at Eigenvalues', () => {
    const clicks = BEATS.filter((b) => b.click !== undefined).map((b) => b.to);
    expect(clicks).toEqual([{ kind: 'node', id: DEMO_CLICKED }, { kind: 'close' }]);
    const order = BEATS.map((b) => b.to.kind);
    expect(order.indexOf('quizzes')).toBeGreaterThan(order.indexOf('node'));
    expect(order.indexOf('close')).toBeGreaterThan(order.indexOf('quizzes'));
    expect(BEATS.find((b) => b.to.kind === 'node' && b.to.id === DEMO_PEEKED)?.click).toBeUndefined();
  });

  it('glides, then rests, each beat in turn', () => {
    expect(beatAt(0)).toMatchObject({ beat: 0, along: 1 });
    const second = starts[1];
    expect(beatAt(second + 0.01).beat).toBe(1);
    expect(beatAt(second + 0.01).along).toBeLessThan(0.05);
    expect(beatAt(second + BEATS[1].move + 0.01).along).toBe(1);
    expect(beatAt(REEL_LENGTH - 1e-6).beat).toBe(BEATS.length - 1);
  });

  it('wraps', () => {
    expect(beatAt(REEL_LENGTH + 1)).toEqual(beatAt(1));
  });

  it('clicks inside a beat’s hold, pressing the pointer around it', () => {
    BEATS.forEach((b, i) => {
      if (b.click === undefined) return;
      expect(b.click).toBeGreaterThan(PRESS);
      expect(b.click + PRESS).toBeLessThan(b.hold);
      const at = starts[i] + b.move + b.click;
      expect(beatAt(at).press).toBeCloseTo(1);
      expect(beatAt(at - PRESS).press).toBeCloseTo(0);
    });
    expect(beatAt(0.3).press).toBe(0);
  });
});

describe('the pointer’s acts', () => {
  it('enters each concept and plan row it lands on, and leaves it as it sets off', () => {
    const acts = all();
    BEATS.forEach((b, i) => {
      if (!hoverable(b.to)) return;
      expect(acts.filter((a) => a.beat === i && a.kind === 'enter')).toHaveLength(1);
      expect(acts.filter((a) => a.beat === i && a.kind === 'leave')).toHaveLength(1);
      expect(acts.findIndex((a) => a.beat === i && a.kind === 'enter')).toBeLessThan(acts.findIndex((a) => a.beat === i && a.kind === 'leave'));
    });
  });

  it('clicks a concept while it is entered, so the card opens out of its peek', () => {
    const acts = all();
    const i = BEATS.findIndex((b) => b.to.kind === 'node' && b.to.id === DEMO_CLICKED);
    const enter = acts.findIndex((a) => a.beat === i && a.kind === 'enter');
    const click = acts.findIndex((a) => a.beat === i && a.kind === 'click');
    const leave = acts.findIndex((a) => a.beat === i && a.kind === 'leave');
    expect(enter).toBeLessThan(click);
    expect(click).toBeLessThan(leave);
  });

  it('does every act once a loop, split anywhere', () => {
    const whole = all();
    for (const cut of [0.5, 3, 7.25, REEL_LENGTH / 2]) expect([...actsBetween(0, cut), ...actsBetween(cut, REEL_LENGTH)]).toEqual(whole);
    expect(actsBetween(2, 2)).toEqual([]);
  });

  it('leaves nothing entered at the end of a loop', () => {
    const entered = new Set<number>();
    for (const a of all()) {
      if (a.kind === 'enter') entered.add(a.beat);
      if (a.kind === 'leave') entered.delete(a.beat);
    }
    expect(entered.size).toBe(0);
  });
});

describe('the pointer’s glide', () => {
  it('leaves and lands at rest, never overshooting', () => {
    expect(glideCurve(0)).toBe(0);
    expect(glideCurve(1)).toBe(1);
    let last = 0;
    for (let x = 0.02; x <= 1; x += 0.02) {
      const y = glideCurve(x);
      expect(y).toBeGreaterThanOrEqual(last);
      expect(y).toBeLessThanOrEqual(1);
      last = y;
    }
    // A soft landing: the last tenth covers little ground.
    expect(1 - glideCurve(0.9)).toBeLessThan(0.02);
  });
});
