import { describe, expect, it } from 'vitest';
import { createGrowth } from './growth';
import { grownAt, radiusAt, rewind } from './rewind';
import { OLIVE } from './species';

// One tree, grown and in full leaf, shared by the tests (a second or so).
const growth = createGrowth(7);
growth.runUntil(g => g.finished, 60);
const engine = growth.engine;
const RATE = OLIVE.defaultThickness;

const segments = (bs: ReturnType<typeof rewind>['branches']) => bs.reduce((n, b) => n + b.segments.length, 0);
const pointCount = (left: number) => {
  const { branches, leaves } = rewind(engine, left, RATE);
  return engine.getStemPoints(branches).length + engine.getLeafBladePoints(branches, leaves).length;
};

describe('the tree growing backwards', () => {
  it('starts from the tree as it stands', () => {
    expect(growth.finished).toBe(true);
    const { branches, leaves } = rewind(engine, 1, RATE);
    expect(branches).toEqual(engine.branches);
    expect(leaves).toEqual(engine.leaves);
  });

  it('thickens a segment the way the engine does', () => {
    for (const b of engine.branches.slice(0, 20)) {
      for (const s of b.segments) expect(radiusAt(s, s.age, RATE)).toBeCloseTo(s.radius, 6);
    }
  });

  it('keeps only what had grown by then, the tip drawn part of the way', () => {
    const left = 0.5;
    const { branches } = rewind(engine, left, RATE);
    const at = Math.pow(left, 0.6) * grownAt(engine);
    for (const b of branches) {
      const whole = b.segments.slice(0, -1);
      for (const s of whole) expect(s.creationTime).toBeLessThanOrEqual(at);
    }
    expect(segments(branches)).toBeLessThan(segments(engine.branches));
    expect(branches.length).toBeGreaterThan(0);
  });

  it('shrinks steadily to nothing, and never touches the engine', () => {
    const before = JSON.stringify(engine.branches.map(b => b.segments.map(s => [s.radius, s.position.toArray()])));
    let last = Infinity;
    for (let left = 1; left >= 0; left -= 0.1) {
      const n = pointCount(left);
      expect(n).toBeLessThanOrEqual(last);
      last = n;
    }
    expect(pointCount(0)).toBe(0);
    expect(JSON.stringify(engine.branches.map(b => b.segments.map(s => [s.radius, s.position.toArray()])))).toBe(before);
  });

  it('folds the leaves before the twigs they hang from go', () => {
    const { branches, leaves } = rewind(engine, 0.7, RATE);
    const ids = new Map(branches.map(b => [b.id, b.segments.length]));
    expect(leaves.length).toBeLessThan(engine.leaves.length);
    for (const l of leaves) {
      expect(ids.get(l.branchId)).toBeGreaterThan(l.segIdx);
      expect(l.scale).toBeLessThanOrEqual(engine.leaves.find(e => e.branchId === l.branchId && e.segIdx === l.segIdx && e.clusterIdx === l.clusterIdx)!.scale);
    }
  });
});
