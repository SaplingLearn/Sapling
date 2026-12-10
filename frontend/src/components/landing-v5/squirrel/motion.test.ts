import { describe, expect, it } from 'vitest';
import { GROUND, type PoseName } from './drawing';
import { BLINK, BLINKS, HOP, LIFT, POP, act, blinkGap, doubleBlink, hopAt, hops, idle, lengthOf, tailPivot, type Move } from './motion';
import { ALL_POSES } from './poses';

const NAMES = Object.keys(ALL_POSES) as PoseName[];

/** Every number in a keyframe's transform, in order. */
const numbers = (k: Keyframe) => (String(k.transform ?? '').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
/** The largest change of any number from one keyframe to the next. */
const largestStep = (m: Move) =>
  Math.max(...m.keyframes.slice(1).map((k, i) => Math.max(...numbers(k).map((v, j) => Math.abs(v - numbers(m.keyframes[i])[j])))));
const AT_REST = /^(translate\(0px, 0px\) )?(scale\(1(, 1)?\)|rotate\(0deg\))$/;

describe('the squirrel’s poses', () => {
  it('each has a tail, fur and a sprout to move, and stands on the ground', () => {
    for (const name of NAMES) {
      const parts = ALL_POSES[name].parts.map((l) => l.part).filter(Boolean);
      expect(parts, name).toEqual(expect.arrayContaining(['tail', 'fur', 'sprout']));
      const lowest = Math.max(...ALL_POSES[name].parts.filter((l) => l.part === 'tail' || l.part === 'fur').map((l) => l.box[3]));
      expect(Math.abs(lowest - GROUND), name).toBeLessThanOrEqual(1);
    }
  });

  it('draws every outline as curves, not straight steps', () => {
    for (const name of NAMES) for (const l of ALL_POSES[name].parts) expect(l.d, name).toMatch(/^M[-\d. ]+c/);
  });

  it('gives an arm of its own only to the poses that move one', () => {
    const armed = NAMES.filter((n) => ALL_POSES[n].arms);
    expect(armed.sort()).toEqual(['cheer', 'point', 'wave']);
    expect(ALL_POSES.cheer.arms?.map((a) => a.side)).toEqual(['left', 'right']);
    for (const name of armed) expect(ALL_POSES[name].keep, name).toMatch(/^M/);
  });
});

describe('the squirrel’s motion', () => {
  it('keeps every pose breathing, its tail and sprout swaying, each loop seamless', () => {
    for (const name of NAMES) {
      const moves = idle(name);
      expect(moves.map((m) => m.part)).toEqual(['breathe', 'tail', 'sprout']);
      for (const m of moves) {
        expect(m.options.iterations).toBe(Infinity);
        expect(numbers(m.keyframes[0])).toEqual(numbers(m.keyframes[m.keyframes.length - 1]));
      }
    }
    expect(idle('sleep')[0].options.duration).toBeGreaterThan(idle('stand')[0].options.duration as number);
  });

  it('samples every move finely, so no part jumps from one frame to the next', () => {
    const all = [...NAMES.flatMap((n) => [...idle(n), ...(act(n)?.moves ?? [])]), BLINK, POP, ...HOP, ...hops(2, true)];
    for (const m of all) {
      const frames = m.keyframes.length - 1;
      expect(frames, m.part).toBeGreaterThanOrEqual(Math.round((Number(m.options.duration) / 1000) * 60) - 1);
      // Heights in drawing units (a peek ducks its whole height); turns and
      // scales in degrees and shares.
      expect(largestStep(m), m.part).toBeLessThan(m.part === 'hop' ? 64 : 6);
    }
  });

  it('starts and ends every one-off move at rest', () => {
    const once = [...NAMES.flatMap((n) => act(n)?.moves ?? []), POP, ...HOP];
    for (const m of once) {
      for (const k of [m.keyframes[0], m.keyframes[m.keyframes.length - 1]]) {
        if (m.part === 'shadow') expect(k).toMatchObject({ transform: 'scale(1)', opacity: 1 });
        else expect(String(k.transform), m.part).toMatch(AT_REST);
      }
    }
  });

  it('hops under gravity: a crouch, a rise slowing to the top, a squash on landing', () => {
    expect(hopAt(0)).toEqual({ up: 0, squash: 0 });
    const top = Math.max(...Array.from({ length: 101 }, (_, i) => hopAt(i / 100).up));
    expect(top).toBeCloseTo(1, 2);
    expect(hopAt(0.15).squash).toBeGreaterThan(0.9); // crouched
    expect(hopAt(0.45).squash).toBeLessThan(0); // stretched as it flies
    expect(Math.max(...Array.from({ length: 30 }, (_, i) => hopAt(0.72 + i / 100).squash))).toBeGreaterThan(0.6); // the landing
    expect(hopAt(1)).toEqual({ up: 0, squash: 0 });
    expect(LIFT).toBeGreaterThan(0);
  });

  it('throws the tail and sprout with the hop, settled by the end', () => {
    const [, , tail, sprout] = hops(1);
    for (const m of [tail, sprout]) {
      expect(m.options.composite).toBe('add');
      expect(Math.max(...m.keyframes.map((k) => Math.abs(numbers(k)[0])))).toBeGreaterThan(5);
      expect(numbers(m.keyframes[m.keyframes.length - 1])[0]).toBe(0);
    }
  });

  it('blinks only open eyes, every 2.4 to 5.6 seconds, sometimes twice', () => {
    expect(BLINKS.has('stand')).toBe(true);
    expect(BLINKS.has('cheer')).toBe(false);
    expect(BLINKS.has('sleep')).toBe(false);
    expect(blinkGap(0)).toBe(2400);
    expect(blinkGap(0.999)).toBeLessThan(5600);
    expect(doubleBlink(0.1)).toBe(true);
    expect(doubleBlink(0.5)).toBe(false);
  });

  it('gives each pose that acts the parts it needs', () => {
    expect(act('wave')?.moves.map((m) => m.part)).toEqual(['arm-right', 'hop']);
    expect(act('cheer')?.moves.map((m) => m.part)).toEqual(['hop', 'shadow', 'tail', 'sprout', 'arm-left', 'arm-right']);
    expect(act('stand')).toBeNull();
    expect(act('sleep')).toBeNull();
    for (const name of NAMES) for (const m of act(name)?.moves ?? []) if (m.part.startsWith('arm')) expect(ALL_POSES[name].arms, name).toBeDefined();
    expect(lengthOf(act('cheer')!.moves)).toBeGreaterThan(2 * lengthOf(HOP.slice(0, 1)));
  });

  it('swings a tail from where it meets the body', () => {
    expect(tailPivot('stand')).toEqual([0.86, 1]);
    expect(tailPivot('sleep')[0]).toBeLessThan(0.5);
  });
});
