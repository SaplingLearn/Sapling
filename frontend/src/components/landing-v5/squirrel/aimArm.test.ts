import { describe, expect, it } from 'vitest';
import { aimArm } from './aimArm';
import { POINT } from './poses/point';

const points = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe('aimArm', () => {
  it('turns the arm up about its shoulder and leaves the rest of the pose alone', () => {
    const up = aimArm(POINT, 'right', -38);
    const [before, after] = [POINT.arms![0], up.arms![0]];
    // M x y L x y A r r 0 0 0 x y L x y A r r 0 0 0 x y: the arcs' radii and
    // flags stay; every end point keeps its distance to the shoulder.
    const [b, a] = [points(before.d), points(after.d)];
    expect(a).toHaveLength(b.length);
    expect([a[4], a[5], a[6], a[7], a[8]]).toEqual([b[4], b[5], b[6], b[7], b[8]]);
    const [px, py] = before.pivot;
    const ends = (n: number[]) => [[n[0], n[1]], [n[2], n[3]], [n[9], n[10]], [n[11], n[12]], [n[18], n[19]]];
    ends(b).forEach(([x, y], i) => {
      const [x2, y2] = ends(a)[i];
      expect(Math.hypot(x2 - px, y2 - py)).toBeCloseTo(Math.hypot(x - px, y - py), 0);
    });
    // The hand (the far end) is higher than it was.
    expect(Math.min(a[3], a[10])).toBeLessThan(Math.min(b[3], b[10]) - 80);
    expect(after.cut).toBe(before.cut);
    expect(up.parts).toBe(POINT.parts);
  });
});
