/**
 * Where the workspace's graph sits in its lane: a lane too small for a
 * course frames the course and always keeps the chosen concept, label and
 * all, inside; nothing is sliced at the lane's edge.
 */
import { describe, expect, it } from 'vitest';
import { MIN_CANVAS, canvasFor, framePan, trimFor, type DrawnNode } from './graphFrame';
import { predictSettle } from './graphView';

const node = (id: string, x: number, y: number, w = 30, labelW = 60): DrawnNode => ({
  id,
  mark: { l: x - w / 2, t: y - w / 2, r: x + w / 2, b: y + w / 2 },
  label: { l: x - labelW / 2, t: y + w / 2 + 2, r: x + labelW / 2, b: y + w / 2 + 16 },
});

describe('the graph’s canvas', () => {
  it('is the lane, inset, where a course fits; else at least MIN_CANVAS, centred', () => {
    expect(canvasFor({ w: 640, h: 560 })).toEqual({ w: 608, h: 528, x: 16, y: 16, roomy: true });
    const small = canvasFor({ w: 344, h: 320 });
    expect(small).toEqual({ w: MIN_CANVAS.w, h: MIN_CANVAS.h, x: (344 - 540) / 2, y: (320 - 420) / 2, roomy: false });
  });
});

describe('framing a course in a small lane', () => {
  const lane = { w: 344, h: 320 };
  const canvas = canvasFor(lane);

  it('centres the course’s box when it fits the lane', () => {
    const nodes = [node('a', 200, 200), node('b', 300, 260), node('other', 40, 40)];
    const pan = framePan(nodes, 'a', new Set(['a', 'b']), lane, canvas);
    // The box runs 170..330 by 185..291: its centre lands on the lane's.
    expect(pan.x).toBeCloseTo(344 / 2 - 250);
    expect(pan.y).toBeCloseTo(320 / 2 - 238);
  });

  it('moves only as far as keeps the chosen concept and its label inside, when the course is wider', () => {
    const nodes = [node('left', 60, 200), node('mid', 270, 200), node('right', 480, 200)];
    const pan = framePan(nodes, 'right', new Set(['left', 'mid', 'right']), lane, canvas);
    const label = nodes[2].label!;
    expect(label.r + pan.x).toBeLessThanOrEqual(lane.w - 8);
    expect(label.l + pan.x).toBeGreaterThanOrEqual(8);
  });

  it('never slides the canvas past its own edges', () => {
    const nodes = [node('corner', 10, 10)];
    const pan = framePan(nodes, 'corner', new Set(['corner']), lane, canvas);
    expect(pan.x).toBeLessThanOrEqual(0);
    expect(pan.y).toBeLessThanOrEqual(0);
    expect(pan.x).toBeGreaterThanOrEqual(lane.w - canvas.w);
    expect(pan.y).toBeGreaterThanOrEqual(lane.h - canvas.h);
  });
});

describe('the lane’s edges', () => {
  const lane = { w: 300, h: 200 };
  const course = new Set(['in', 'cut']);

  it('leave out a framed concept’s label the edge would slice, never its neighbours’', () => {
    const trim = trimFor([node('in', 150, 80), node('cut', 290, 80)], { x: 0, y: 0 }, lane, course, null);
    expect([...trim.labels]).toEqual(['cut']);
    expect(trim.nodes.size).toBe(0);
  });

  it('leave out another course’s node unless it is wholly inside, and anything under the zoom buttons', () => {
    const nodes = [node('in', 150, 80), node('peek', 285, 20), node('far', 100, 120), node('under', 40, 60)];
    const zoom = { l: 20, t: 30, r: 60, b: 110 };
    const trim = trimFor(nodes, { x: 0, y: 0 }, lane, course, zoom);
    expect([...trim.nodes].sort()).toEqual(['peek', 'under']);
  });

  it('read the canvas where it sits in the lane', () => {
    const trim = trimFor([node('in', 150, 80)], { x: 120, y: 0 }, lane, course, null);
    expect([...trim.labels]).toEqual(['in']);
  });

  it('trim only labels when the whole semester is framed', () => {
    const trim = trimFor([node('a', 290, 80), node('b', 150, 80)], { x: 0, y: 0 }, lane, null, null);
    expect([...trim.labels]).toEqual(['a']);
    expect(trim.nodes.size).toBe(0);
  });
});

describe('reading where an easing zoom will settle', () => {
  // The graph eases its view by a fixed share a frame: a node's place after
  // n frames is T + (start - T) * 0.78^n.
  const eased = (n: number, from: number, to: number) => to + (from - to) * 0.78 ** n;
  const frame = (n: number): DrawnNode[] => [node('t', eased(n, 40, 300), eased(n, 30, 200)), node('o', eased(n, 400, 120), eased(n, 60, 260))];

  it('says nothing before four frames, or while nothing moves', () => {
    expect(predictSettle([frame(0), frame(1), frame(2)], 't')).toBeNull();
    expect(predictSettle([frame(60), frame(61), frame(62), frame(63)], 't')).toBeNull();
  });

  it('puts every node where the ease ends, a few frames in', () => {
    const settle = predictSettle([frame(0), frame(1), frame(2), frame(3)], 't')!;
    const at = (id: string) => settle.find((n) => n.id === id)!.mark!;
    expect((at('t').l + at('t').r) / 2).toBeCloseTo(300, 0);
    expect((at('t').t + at('t').b) / 2).toBeCloseTo(200, 0);
    expect((at('o').l + at('o').r) / 2).toBeCloseTo(120, 0);
    expect((at('o').t + at('o').b) / 2).toBeCloseTo(260, 0);
  });

  it('waits while the steps do not shrink by one share', () => {
    const jerky = [frame(0), frame(1), frame(3), frame(4)];
    expect(predictSettle(jerky, 't')).toBeNull();
  });
});
