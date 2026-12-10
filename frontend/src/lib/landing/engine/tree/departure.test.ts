import { describe, expect, it } from 'vitest';
import { HERO_RUNWAY } from '@/components/landing-v5/hero/parts';
import { PIN_SCREENS, centredView, departureAt, type Departure } from './departure';

const PARTS: Array<keyof Departure> = ['copy', 'centre', 'rewind', 'meadow', 'ground'];

describe('the hero departure', () => {
  it('fades the copy, centres the tree, ungrows it, then clears the ground', () => {
    expect(departureAt(0)).toEqual({ copy: 0, centre: 0, rewind: 0, meadow: 0, ground: 0 });
    const a = departureAt(0.2), b = departureAt(0.46), c = departureAt(0.95), d = departureAt(1.2);
    expect(a.copy).toBeGreaterThan(0.8);
    expect(a.rewind).toBe(0);
    expect(b.copy).toBe(1);
    expect(b.centre).toBe(1);
    expect(b.rewind).toBeLessThan(0.1);
    // The tree is gone before the meadow's plants, and they before the ground.
    expect(c.rewind).toBe(1);
    expect(c.meadow).toBeLessThan(1);
    expect(departureAt(1).meadow).toBe(1);
    expect(departureAt(1).ground).toBeLessThan(1);
    for (const k of PARTS) expect(d[k]).toBe(1);
  });

  it('only moves forward as the scroll does', () => {
    let last = departureAt(0);
    for (let p = 0; p <= 1.6; p += 0.01) {
      const now = departureAt(p);
      for (const k of PARTS) expect(now[k]).toBeGreaterThanOrEqual(last[k]);
      last = now;
    }
  });

  it('keeps the runway class in step with PIN_SCREENS', () => {
    expect(HERO_RUNWAY).toContain(`h-[${Math.round((1 + PIN_SCREENS) * 100)}svh]`);
  });
});

describe('the view moving to the middle', () => {
  it('draws the tree in the middle of the window once centred', () => {
    const view = { fullWidth: 1440, fullHeight: 900, offsetX: 0, offsetY: 0 };
    const next = centredView(view, 1440, 900, 0.7, 0.45, 1);
    // The tree's middle was at 1008 px across; the window now starts 288 px
    // further right in the full view, so it stands at 720.
    expect(next.offsetX).toBeCloseTo(288);
    expect(next.offsetY).toBeCloseTo(-45);
    expect(centredView(view, 1440, 900, 0.7, 0.45, 0)).toEqual(view);
  });
});
