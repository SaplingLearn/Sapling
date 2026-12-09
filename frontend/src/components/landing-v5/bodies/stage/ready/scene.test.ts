import { describe, expect, it } from 'vitest';
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { fits } from './painter';
import { BEAT, E, S, SEGMENT_RADIUS, cameraAt, centreAt, frameAt, layoutNames, nameAt, puppetAt, puppetBox, type NodeSeat, type SegmentBox } from './scene';
import { APPROACH, damp, progressOf, TAU } from './useScene';

/** Measured at 1440 x 900 (frame px): Vector spaces' node and segment. */
const seat: NodeSeat = { x: 265, y: 175, r: 22, alpha: 1 };
const seg: SegmentBox = { x: 602, y: 440, w: 61, h: 100 };

describe('exam ready: the storyboard', () => {
  it('starts on the whole map and ends on the bar, with nothing moving at the ends', () => {
    expect(frameAt(0)).toMatchObject({ lane: 1, rest: 1, swapped: false, fall: 0, arc: 0, bar: false, head: 0 });
    expect(frameAt(0).labels).toEqual([1, 0]);
    expect(frameAt(1)).toMatchObject({ rest: 0, swapped: true, fall: 1, arc: 1, bar: true, head: 1 });
    expect(frameAt(1).labels).toEqual([0, 1]);
    expect(frameAt(BEAT.approach[0]).lane).toBe(0);
    expect(-APPROACH).toBeLessThanOrEqual(BEAT.approachEarly[0]);
  });

  it('ends before the pin does: the last beat leaves a short hold', () => {
    const last = Math.max(...Object.values(BEAT).map((b) => b[1]));
    expect(last).toBeLessThan(1);
    // The guide is centred as the last node lands (the camera), so the
    // hold starts once its caption is in.
    expect(last).toBeGreaterThan(0.85);
  });

  it('plays one beat at a time', () => {
    expect(frameAt(BEAT.fall[0]).rest).toBe(0);
    expect(frameAt(BEAT.fall[0]).swapped).toBe(false);
    expect(frameAt(BEAT.arc[0]).arc).toBe(0);
    expect(frameAt(BEAT.arc[1] - 0.001).bar).toBe(false);
    expect(frameAt(BEAT.arc[1]).bar).toBe(true);
  });

  it('keeps what the morph shows centred: still on the whole map, the group in the middle once it lands', () => {
    // Two nodes high in a 600 px frame, the panel laid out low (380..520).
    const seats: NodeSeat[] = [{ x: 100, y: 120, r: 20, alpha: 1 }, { x: 300, y: 160, r: 20, alpha: 1 }];
    const segs: SegmentBox[] = [{ x: 60, y: 400, w: 200, h: 60 }, { x: 260, y: 400, w: 60, h: 60 }];
    const names = [{ x: 80, y: 145, w: 60, h: 18 }, { x: 280, y: 185, w: 60, h: 18 }];
    const block = { top: 380, bottom: 520 };
    const cam = (p: number) => cameraAt(seats, segs, names, block, frameAt(p), 1, 600);
    // The whole map: no move.
    expect(cam(0)).toBeCloseTo(0, 6);
    // Once landed, the panel's middle is the frame's: (380 + 520) / 2 + cam = 300.
    expect(cam(1)).toBeCloseTo(300 - 450, 6);
    // Mid-morph, the group (the arc's traveller over the bar, the panel) is centred.
    const f = frameAt(0.6);
    const c = centreAt(seats[1], segs[1], f.arc, true);
    const top = Math.min(block.top, c.y - 20, centreAt(seats[0], segs[0], f.fall, false).y - 20);
    expect(cam(0.6)).toBeCloseTo(300 - (top + block.bottom) / 2, 6);
    // No jump anywhere along the scroll.
    for (let p = 0; p < 1; p += 0.01) expect(Math.abs(cam(p + 0.01) - cam(p))).toBeLessThan(40);
  });

  it('brings the guide’s title and takeaways in after the bar, and centres the whole page', () => {
    expect(frameAt(BEAT.arc[1]).page).toEqual([0, 0]);
    expect(BEAT.pageTop[0]).toBeGreaterThan(BEAT.arc[1]);
    expect(BEAT.pageFoot[0]).toBeGreaterThan(BEAT.pageTop[0]);
    expect(frameAt(1).page).toEqual([1, 1]);
    const seats: NodeSeat[] = [{ x: 100, y: 120, r: 20, alpha: 1 }];
    const segs: SegmentBox[] = [{ x: 60, y: 400, w: 200, h: 60 }];
    const names = [{ x: 80, y: 145, w: 60, h: 18 }];
    // The panel 380..520, its title 90 px over it, its takeaways 120 px under.
    const block = { top: 380, bottom: 520, above: 90, below: 120 };
    const cam = (p: number) => cameraAt(seats, segs, names, block, frameAt(p), 0, 600);
    expect(cam(1)).toBeCloseTo(300 - (290 + 640) / 2, 6);
    // Before the page comes in, the panel alone is centred.
    expect(cam(BEAT.pageTop[0])).toBeCloseTo(300 - 450, 6);
    for (let p = 0.8; p < 1; p += 0.005) expect(Math.abs(cam(p + 0.005) - cam(p))).toBeLessThan(12);
  });

  it('leaves out the takeaways, then the title, where the frame has no room', () => {
    const block = { top: 200, bottom: 360 };
    expect(fits(block, 90, 120, 600)).toEqual({ above: 90, below: 120 });
    expect(fits(block, 90, 120, 420)).toEqual({ above: 90, below: 0 });
    expect(fits(block, 90, 120, 260)).toEqual({ above: 0, below: 0 });
  });

  it('shows exactly one label at each rest', () => {
    for (const p of [0.3, 0.6, 0.97]) expect(frameAt(p).labels.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it('wide: two steps, a dot each, the rule full once the guide is on', () => {
    expect(frameAt(0, false, true)).toMatchObject({ dots: [1, 0], links: [0], lift: [0, 0] });
    expect(frameAt(1, false, true)).toMatchObject({ dots: [1, 1], links: [1] });
  });
});

describe('exam ready: the morph', () => {
  it('starts as the node and ends as the segment', () => {
    const box = puppetBox(seat, seg);
    const a = puppetAt(seat, seg, 0, true);
    expect(box.x + box.w / 2 + a.dx).toBeCloseTo(seat.x, 6);
    expect(box.y + box.h / 2 + a.dy).toBeCloseTo(seat.y, 6);
    expect(a.outline).toBe(1);
    expect(a.body).toBe(0);
    const z = puppetAt(seat, seg, 1, true);
    expect(z.dx).toBeCloseTo(0, 6);
    expect(z.dy).toBeCloseTo(0, 6);
    expect(box.w - z.inset.left - z.inset.right).toBeCloseTo(seg.w, 6);
    expect(box.h - z.inset.top - z.inset.bottom).toBeCloseTo(seg.h, 6);
    expect(z.round).toBe(SEGMENT_RADIUS);
    expect(z.body).toBe(1);
  });

  it('keeps the arc over the bar until it is over its slot', () => {
    const mid = centreAt(seat, seg, 0.5, true);
    expect(mid.y).toBeLessThan(seg.y - 40);
  });

  it('carries each name from under its node to under its segment', () => {
    const name = { x: 230, y: 200, w: 96, h: 18 };
    expect(nameAt(seat, seg, name, { x: 567, y: 550 }, 0, true)).toEqual({ dx: 0, dy: 0 });
    const end = nameAt(seat, seg, name, { x: 567, y: 550 }, 1, true);
    expect(name.x + end.dx).toBeCloseTo(567, 6);
    expect(name.y + end.dy).toBeCloseTo(550, 6);
  });

  it('lays names in one row where they fit, two where they would touch', () => {
    const segs = [0, 1, 2, 3].map((i) => ({ x: 12 + i * 103, y: 0, w: i < 3 ? 100 : 33, h: 70 }));
    const { rows } = layoutNames(segs, [85, 112, 95, 95].map((w) => ({ w, h: 18 })), 80, 12, 346, 40);
    expect(rows).toBe(2);
    const wide = layoutNames(segs.map((s) => ({ ...s, x: s.x * 2, w: s.w * 2 })), [85, 112, 95, 95].map((w) => ({ w, h: 18 })), 80, 24, 700, 40);
    expect(wide.rows).toBe(1);
  });

  it('shares the bar by tier for every quiz outcome (3:3:3:1, 5:3:3:1, 1:3:3:1)', () => {
    const room = (store: number) => stageGuide(store).bars.map((b) => b.weight);
    const ratio = (w: number[]) => w.map((x) => Math.round(x / w[3]));
    expect(ratio(room(THREAD_START_MASTERY))).toEqual([3, 3, 3, 1]);
    expect(ratio(room(0.2))).toEqual([5, 3, 3, 1]);
    expect(ratio(room(0.97))).toEqual([1, 3, 3, 1]);
  });
});

describe('exam ready: the scroll', () => {
  it('maps the track to its travel, reading a little before the pin', () => {
    expect(progressOf(0, 2160, 900)).toBe(0);
    expect(progressOf(-630, 2160, 900)).toBe(0.5);
    expect(progressOf(-5000, 2160, 900)).toBe(1);
    expect(progressOf(126, 2160, 900)).toBeCloseTo(-0.1, 6);
    expect(progressOf(5000, 2160, 900)).toBe(-APPROACH);
  });

  it('follows on a lag and settles exactly', () => {
    expect(damp(0, 1, TAU)).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(damp(0.99995, 1, 1 / 60)).toBe(1);
  });

  it('eases', () => {
    expect(S(0, 1, 0.5)).toBe(0.5);
    expect(E(0, 1, 0.5)).toBe(0.5);
    expect(E(0, 1, 2)).toBe(1);
  });
});
