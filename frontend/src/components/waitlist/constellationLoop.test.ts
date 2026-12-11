import { describe, expect, it } from 'vitest';

import { GATHERED, LOOP, PERIOD, SCATTERED, frameAt } from './constellationLoop';

describe('the waitlist constellation loop', () => {
  it('opens on the scattered cloud and gathers into the 3D map', () => {
    expect(frameAt(0, true)).toMatchObject({ through: SCATTERED, flat: 0, turn: 0, graph: false });
    expect(frameAt(LOOP.lift, true).through).toBeCloseTo(GATHERED);
    // the first lift is the gather: nothing is flat yet
    expect(frameAt(LOOP.lift / 2, true).flat).toBe(0);
  });

  it('turns once round in 3D and faces the front as it presses flat', () => {
    const mid = frameAt(LOOP.move / 2, true);
    expect(mid.turn).toBeCloseTo(Math.PI);
    expect(mid.flat).toBe(0);
    const pressed = frameAt(LOOP.move - 0.001, true);
    expect(pressed.turn).toBeCloseTo(2 * Math.PI, 2);
    expect(pressed.flat).toBeCloseTo(1, 2);
  });

  it('shows the real 2D graph while flat, then lifts back into 3D', () => {
    const held = frameAt(LOOP.move + LOOP.hold / 2, true);
    expect(held).toMatchObject({ flat: 1, fillers: 1, lines: 1, graph: true });
    // the graph fades before the next lift starts
    expect(frameAt(PERIOD - LOOP.fade / 2, true).graph).toBe(false);
    const lifting = frameAt(PERIOD + LOOP.lift / 2, true);
    expect(lifting.flat).toBeGreaterThan(0);
    expect(lifting.flat).toBeLessThan(1);
    expect(lifting.through).toBe(GATHERED);
    expect(frameAt(PERIOD + LOOP.lift, true).flat).toBe(0);
  });

  it('stays 3D, turning, until the 2D graph has been laid out', () => {
    for (const s of [LOOP.move - 1, LOOP.move + 1, PERIOD + 1]) {
      const f = frameAt(s, false);
      expect(f.flat).toBe(0);
      expect(f.graph).toBe(false);
    }
  });
});
