import { describe, expect, it } from 'vitest';
import { DEMO_OPENED } from '@/lib/landing/dashboardDemo';
import { BEATS, GREETING, HOME_UNTIL, HOMEWORK_ROW, PRESS, REEL_LENGTH, SCREEN_PATH, actsBetween, beatAt, clockAfter, glideCurve, hoverable, screenFor, type Act } from './script';

const all = (): Act[] => actsBetween(0, REEL_LENGTH);
const starts = BEATS.map((_, i) => BEATS.slice(0, i).reduce((sum, b) => sum + b.move + b.hold, 0));

describe('the dashboard recording’s script', () => {
  it('runs 16 to 22 seconds', () => {
    expect(REEL_LENGTH).toBeGreaterThanOrEqual(16);
    expect(REEL_LENGTH).toBeLessThanOrEqual(22);
  });

  it('starts and ends at rest, so the loop has no seam', () => {
    expect(BEATS[0].to.kind).toBe('rest');
    expect(BEATS[0].move).toBe(0);
    expect(BEATS[BEATS.length - 1].to.kind).toBe('rest');
  });

  it('opens Eigenvalues, takes it to the tutor, and comes back by the sidebar', () => {
    const clicks = BEATS.filter((b) => b.click !== undefined).map((b) => b.to);
    expect(clicks).toEqual([{ kind: 'node', id: DEMO_OPENED }, { kind: 'learn' }, { kind: 'nav', href: '/dashboard' }]);
    expect(BEATS.map((b) => b.to.kind)).toEqual(['rest', 'node', 'quizzes', 'learn', 'reply', 'rail', 'nav', 'plan', 'rest']);
    expect(BEATS.find((b) => b.to.kind === 'plan')?.to).toEqual({ kind: 'plan', testId: HOMEWORK_ROW });
  });

  it('reaches the rail before it picks a destination, long enough for the rail to open', () => {
    const rail = BEATS.find((b) => b.to.kind === 'rail');
    const nav = BEATS.find((b) => b.to.kind === 'nav');
    expect(rail?.to).toEqual({ kind: 'rail', href: nav?.to.kind === 'nav' ? nav.to.href : null });
    expect(rail?.click).toBeUndefined();
    // The app's rail waits 120 ms, then widens for about a third of a second.
    expect(rail?.hold).toBeGreaterThanOrEqual(0.6);
  });

  it('stays on the tutor about two seconds, the pointer still', () => {
    const hold = BEATS.find((b) => b.to.kind === 'reply')?.hold ?? 0;
    expect(hold).toBeGreaterThanOrEqual(2);
    expect(hold).toBeLessThanOrEqual(2.5);
  });

  it('knows the screens its presses open, and no others', () => {
    expect(screenFor('/learn?topic=Eigenvalues&mode=socratic')).toBe('tutor');
    expect(screenFor(SCREEN_PATH.dashboard)).toBe('dashboard');
    expect(screenFor('/dashboard#plan')).toBe('dashboard');
    expect(screenFor('/study')).toBeNull();
    expect(screenFor('/learning')).toBeNull();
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
  it('enters each concept, plan row and sidebar spot it lands on, and leaves it as it sets off', () => {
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
    const i = BEATS.findIndex((b) => b.to.kind === 'node' && b.to.id === DEMO_OPENED);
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

describe('the first beat’s wait for the greeting', () => {
  /** Runs the clock at 60 frames a second until `stop`, the greeting typed from `typedAt` seconds of real time on. */
  function run(seconds: number, typedAt: number) {
    let state = { time: 0, waited: 0 };
    const frames = Math.round(seconds * 60);
    for (let i = 0; i < frames; i++) state = clockAfter(state.time, 1 / 60, { typed: i / 60 >= typedAt, waited: state.waited });
    return state;
  }

  it('stops inside the first beat, with time left to read the greeting before the pointer sets off', () => {
    expect(HOME_UNTIL).toBeGreaterThan(0);
    expect(HOME_UNTIL).toBeCloseTo(BEATS[0].move + BEATS[0].hold - GREETING.read);
    expect(beatAt(HOME_UNTIL).beat).toBe(0);
  });

  it('runs on untouched once the greeting is whole', () => {
    const on = clockAfter(HOME_UNTIL - 0.01, 0.05, { typed: true, waited: 0 });
    expect(on.time).toBeCloseTo(HOME_UNTIL + 0.04);
    expect(on.waited).toBe(0);
    expect(run(2, 0).time).toBeCloseTo(2);
  });

  it('holds the clock while the greeting is still typing, then goes on from there', () => {
    // The greeting takes about a second; the first beat is shorter.
    const typing = run(1, 1.2);
    expect(typing.time).toBe(HOME_UNTIL);
    expect(typing.waited).toBeGreaterThan(0);
    const after = run(1.2 + 0.5, 1.2);
    expect(after.time).toBeCloseTo(HOME_UNTIL + 0.5, 1);
  });

  it('never waits past its limit: a greeting that never reports does not stall the reel', () => {
    const stuck = run(HOME_UNTIL + GREETING.wait + 1, Infinity);
    expect(stuck.waited).toBeGreaterThanOrEqual(GREETING.wait);
    expect(stuck.waited).toBeLessThan(GREETING.wait + 0.05);
    expect(stuck.time).toBeGreaterThan(HOME_UNTIL + 0.9);
  });

  it('waits only at the first beat’s end, not later in the reel', () => {
    const later = clockAfter(HOME_UNTIL + 1, 0.05, { typed: false, waited: 0 });
    expect(later.time).toBeCloseTo(HOME_UNTIL + 1.05);
    expect(later.waited).toBe(0);
  });
});
