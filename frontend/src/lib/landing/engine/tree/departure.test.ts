import { describe, expect, it } from 'vitest';
import { HERO_RUNWAY } from '@/components/landing-v5/hero/parts';
import { PIN_SCREENS, centredView, departureAt, scatter, type ScatterView } from './departure';

/** A camera looking down -z: right is +x, up is +y. */
const VIEW: ScatterView = { cx: 0, cy: 2, cz: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, halfW: 4, halfH: 2.5, top: 4 };

function tree(n: number): Float32Array {
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pts.set([Math.sin(i) * 0.8, (i / n) * 4, Math.cos(i) * 0.8], i * 3);
  return pts;
}

describe('the hero departure', () => {
  it('fades the copy first, then centres the tree, then breaks it apart', () => {
    expect(departureAt(0)).toEqual({ copy: 0, centre: 0, burst: 0, ground: 0, fade: 0, zoom: 1 });
    const a = departureAt(0.2), b = departureAt(0.48), c = departureAt(1.2);
    expect(a.copy).toBeGreaterThan(0.8);
    expect(a.burst).toBe(0);
    expect(b.copy).toBe(1);
    expect(b.centre).toBe(1);
    expect(b.burst).toBe(0);
    expect(c.burst).toBe(1);
    expect(c.fade).toBe(1);
    expect(c.ground).toBe(1);
  });

  it('only moves forward as the scroll does', () => {
    let last = departureAt(0);
    for (let p = 0; p <= 1.6; p += 0.01) {
      const now = departureAt(p);
      for (const k of ['copy', 'centre', 'burst', 'ground', 'fade'] as const) expect(now[k]).toBeGreaterThanOrEqual(last[k]);
      last = now;
    }
  });

  it('keeps the runway class in step with PIN_SCREENS', () => {
    expect(HERO_RUNWAY).toContain(`h-[${Math.round((1 + PIN_SCREENS) * 100)}svh]`);
  });
});

describe('the tree coming apart', () => {
  it('leaves the tree alone before the burst', () => {
    const pts = tree(50);
    expect(scatter(pts, 'leaf', 0, VIEW, 1)).toBe(pts);
  });

  it('carries every point the tree is made of, start to end', () => {
    const pts = tree(400);
    for (const b of [0.1, 0.4, 0.7, 1]) expect(scatter(pts, 'leaf', b, VIEW, 1).length).toBe(pts.length);
  });

  it('spreads the points over the window, in its plane, at their own depth', () => {
    const pts = tree(2000);
    const out = scatter(pts, 'stem', 1, VIEW, 0);
    let left = 0, right = 0, high = 0, low = 0;
    for (let i = 0; i < out.length; i += 3) {
      // The camera looks down z: a point keeps its depth.
      expect(out[i + 2]).toBeCloseTo(pts[i + 2], 5);
      if (out[i] < -VIEW.halfW / 2) left++;
      if (out[i] > VIEW.halfW / 2) right++;
      if (out[i + 1] > VIEW.cy + VIEW.halfH / 2) high++;
      if (out[i + 1] < VIEW.cy - VIEW.halfH / 2) low++;
    }
    // Evenly: each outer band holds about its share, none is left empty.
    for (const band of [left, right, high, low]) expect(band).toBeGreaterThan(2000 * 0.25);
  });

  it('plays back exactly when scrolled back', () => {
    const pts = tree(100);
    expect(Array.from(scatter(pts, 'flower', 0.5, VIEW, 2))).toEqual(Array.from(scatter(pts, 'flower', 0.5, VIEW, 2)));
  });
});

describe('the view moving to the middle', () => {
  it('draws the tree in the middle of the window once centred', () => {
    const view = { fullWidth: 1440, fullHeight: 900, offsetX: 0, offsetY: 0 };
    const next = centredView(view, 1440, 900, 0.7, 0.45, 1, 1);
    // The tree's middle was at 1008 px across; the window now starts 288 px
    // further right in the full view, so it stands at 720.
    expect(next.offsetX).toBeCloseTo(288);
    expect(next.offsetY).toBeCloseTo(-45);
    expect(centredView(view, 1440, 900, 0.7, 0.45, 0, 1)).toEqual(view);
  });
});
