/**
 * The act's hand-off to the stage (useHandOff, handOffTimeline), without a
 * browser: on the stacked page nothing of the stage while the act's title
 * card is on screen; on the pinned one the act's page moves onto the frame
 * in one eased move with the map inside it, the named points on their
 * seats by the time it lands, the card fading off the real graph only once
 * landed, then a hold; the card always holds the frame and the map, so
 * nothing is drawn outside a visible frame; and the zone's CSS twins agree.
 */
import { describe, expect, it } from 'vitest';
import { HUB_CLEAR, bowAt, carried, mapPoint, nameAt } from '@/lib/landing/engine/constellation/handOff';
import { FRAME_RUNWAY } from '../../kit/Constellation';
import { FRAME_QUERY, FRAME_ZONE, HANDOFF_BEATS, beatShown } from '../../kit/constellationBeats';
import { RELEASE_MS, RISE_MS, UNSEATED, cardClock } from './handOffCard';
import { CARD_GONE, CROSS, GROUP, LEFT, MOVE, RAIL_CLEAR, RAIL_STEP, SEAT, clipAt, edgePasses, fitAt, handOffAt, insetOf, landingBox, mapRect, railGates, railShown, scopeShown, seatMapAt, stackedShownAt } from './handOffTimeline';
import { PIN_PULL_UP, ZONE_TRACK } from './pinnedParts';
import { TRACK_HEIGHT } from './steps';
import { PIN_QUERY } from './usePinnedLoop';

const samples = (step = 0.01) => Array.from({ length: Math.round(1 / step) + 1 }, (_, i) => i * step);
type Box = { left: number; top: number; width: number; height: number };
const inside = (a: Box, b: Box, slack = 0.5) =>
  a.left >= b.left - slack && a.top >= b.top - slack && a.left + a.width <= b.left + b.width + slack && a.top + a.height <= b.top + b.height + slack;

/** Windows that pin, their frames as the pinned stage lays them out, the
 *  act's map box and its seats' box (measured at 1440 x 900; scaled). */
const WINDOWS = [
  { view: { width: 1440, height: 900 }, frame: { left: 565, top: 100, width: 714, height: 731 } },
  { view: { width: 1728, height: 1117 }, frame: { left: 676, top: 112, width: 868, height: 820 } },
  { view: { width: 1288, height: 800 }, frame: { left: 520, top: 100, width: 640, height: 636 } },
].map((w) => {
  const k = w.view.width / 1440;
  return {
    ...w,
    act: { left: 280 * k, top: 225 * k, width: 900 * k, height: 360 * k },
    seats: { left: w.frame.left + 50, top: w.frame.top + 40, width: w.frame.width - 110, height: w.frame.height - 160 },
  };
});

describe('the stacked hand-off', () => {
  it('draws nothing of the stage until the act’s title card has gone', () => {
    const card = HANDOFF_BEATS.length - 1;
    expect(beatShown(HANDOFF_BEATS[card], card, 1, CARD_GONE)).toBe(0);
    expect(beatShown(HANDOFF_BEATS[card], card, 1, CARD_GONE - 0.01)).toBeGreaterThan(0);
    for (const t of [0.7, 0.8, 0.9, CARD_GONE - 0.001]) expect(stackedShownAt(t, 1)).toBe(0);
    expect(stackedShownAt(CARD_GONE, 1)).toBe(1);
  });
});

describe('the frame hand-off', () => {
  it('moves the act’s page onto the frame in one eased move, still where it starts and lands', () => {
    expect(handOffAt(0)).toMatchObject({ e: 0, ambient: 1, fillers: 1, names: 1, flat: 0, paper: 0, act: 1 });
    expect(handOffAt(1)).toMatchObject({ e: 1, ambient: 0, fillers: 0, names: 0, flat: 1, paper: 1, act: 0 });
    let last = -1;
    for (const h of samples()) {
      const { e } = handOffAt(h);
      expect(e).toBeGreaterThanOrEqual(last);
      last = e;
    }
    // No speed at either end: the scroll starting or stopping never jolts it.
    expect(handOffAt(MOVE[0] + 0.005).e).toBeLessThan(0.001);
    expect(1 - handOffAt(MOVE[1] - 0.005).e).toBeLessThan(0.001);
  });

  it('stops the scene’s own motion first, and seats the named points while the picture is still large', () => {
    for (const h of samples()) {
      const b = handOffAt(h);
      if (b.e > 0.04) expect(b.ambient).toBe(0);
      // The concept names stay up the whole way.
      expect(b.lead).toBe(1);
      if (b.flat > 0) expect(b.e).toBeGreaterThan(0);
      // Seated, the fillers and the names the real graph does not draw
      // are gone, and the rest of the move is one shrink.
      if (b.flat >= 1) expect([b.group, b.fillers, b.names]).toEqual([1, 0, 0]);
    }
    expect(handOffAt(SEAT[1]).e).toBeLessThan(0.5);
    // Each course is carried to its place before its points finish
    // spreading onto their seats.
    expect(GROUP[1]).toBeLessThan(SEAT[1]);
  });

  it('fades the card off the real graph only once it has landed, then holds still', () => {
    for (const h of samples()) {
      const b = handOffAt(h);
      if (b.act < 1) expect([b.e, b.flat]).toEqual([1, 1]);
    }
    expect(CROSS[0] - MOVE[1]).toBeGreaterThanOrEqual(0.04);
    expect(1 - CROSS[1]).toBeGreaterThan(0.2 - 1e-9);
  });

  it('keeps the card round the frame and the real picture inside the card, its left edge leading, at every width that pins', () => {
    for (const { view, frame, seats } of WINDOWS) {
      const card = landingBox(frame, frame.top + frame.height - 60);
      for (const h of samples()) {
        const b = handOffAt(h);
        const clip = clipAt(view, card, b.e, b.left);
        expect(inside(card, clip)).toBe(true);
        expect(inside(mapRect(seats, seatMapAt(clip, card)), clip)).toBe(true);
        if (h >= LEFT[1]) expect(clip.left).toBeCloseTo(card.left);
      }
      // It lands 1 px inside the frame, so the frame's own border shows,
      // its foot on the key's top, the real picture where the graph has it.
      const landed = clipAt(view, card, 1, 1);
      const want = { left: frame.left + 1, top: frame.top + 1, width: frame.width - 2, height: frame.height - 61 };
      for (const k of ['left', 'top', 'width', 'height'] as const) expect(landed[k]).toBeCloseTo(want[k], 6);
      expect(seatMapAt(card, card)).toEqual({ scale: 1, x: 0, y: 0 });
    }
  });

  it('carries each course whole to its place inside the card, then only shrinks the picture', () => {
    for (const { view, frame, act, seats } of WINDOWS) {
      const card = landingBox(frame);
      for (const spread of [0.6, 0.9, 1.3]) {
        // Three courses: a hub and six points round it, in the act's map
        // and on their seats (the real graph draws a course `spread` times
        // the act's size; the seats lie inside their box).
        const reach = act.height * 0.25;
        const seatReach = Math.min(reach * spread, seats.height / 4, seats.width / 6);
        const courses = [
          { hub: { x: act.left + act.width * 0.2, y: act.top + reach }, seat: { x: seats.left + seats.width / 2, y: seats.top + seatReach } },
          { hub: { x: act.left + act.width / 2, y: act.top + act.height - reach }, seat: { x: seats.left + seatReach, y: seats.top + seats.height - seatReach } },
          { hub: { x: act.left + act.width * 0.8, y: act.top + act.height / 2 }, seat: { x: seats.left + seats.width - seatReach, y: seats.top + seats.height - seatReach } },
        ];
        let last = Infinity;
        for (const h of samples()) {
          const b = handOffAt(h);
          const clip = clipAt(view, card, b.e, b.left);
          const map = seatMapAt(clip, card);
          if (b.flat >= 1) expect(map.scale).toBeLessThanOrEqual(last + 1e-9);
          last = map.scale;
          const fit = fitAt(act, mapRect(seats, map), card, b.group, spread * map.scale);
          for (const { hub, seat } of courses) {
            for (let k = 0; k <= 6; k++) {
              const dir = k ? { x: Math.cos(k), y: Math.sin(k) } : { x: 0, y: 0 };
              const p = carried({ x: hub.x + dir.x * reach, y: hub.y + dir.y * reach }, fit, hub, mapPoint(seat, map), b.group);
              const on = mapPoint({ x: seat.x + dir.x * seatReach, y: seat.y + dir.y * seatReach }, map);
              const at = { left: p.x + (on.x - p.x) * b.flat, top: p.y + (on.y - p.y) * b.flat, width: 0, height: 0 };
              // Before the points are seated, a course may still reach past
              // the card's edge, as the act draws it; seated, never.
              if (b.flat >= 1) expect(inside(at, clip, 1)).toBe(true);
            }
          }
        }
      }
    }
  });

  it('clips the act’s screen to the card, its corners the frame’s once landed', () => {
    const view = { width: 1440, height: 900 };
    expect(insetOf(clipAt(view, WINDOWS[0].frame, 0), view, 0)).toBe('inset(0.0px 0.0px 0.0px 0.0px round 0.0px)');
    expect(insetOf(clipAt(view, WINDOWS[0].frame, 1), view, 22)).toBe('inset(100.0px 161.0px 69.0px 565.0px round 22.0px)');
  });

  it('takes a name the real graph draws onto it, and leaves the others where their points are', () => {
    const fit = { scale: 0.5, x: 100, y: 40 };
    // `at` is the point already fitted and carried; the name keeps its
    // reach beside it, scaled with the picture.
    const way = { at: { x: 200, y: 300 }, reach: 20, fit, scale: 1.25, label: { x: 700, y: 520, size: 20 }, own: { x: 700, y: 500, r: 8 } };
    expect(nameAt({ ...way, flat: 0, label: undefined, scale: 1 })).toEqual({ x: 210, y: 300, shift: 0, scale: 1 });
    expect(nameAt({ ...way, flat: 0 })).toMatchObject({ x: 210, y: 300, scale: 1 });
    expect(nameAt({ ...way, flat: 1 })).toEqual({ x: 700, y: 520, shift: -50, scale: 1.25 });
    // On the way it keeps to its point, closing in to its disc as it drops
    // beside it, then slides in under it.
    for (const flat of [0.25, 0.5, 0.75]) {
      const at = nameAt({ ...way, flat });
      const point = { x: 200 + 500 * flat, y: 300 + 200 * flat };
      expect(at.y - point.y).toBeGreaterThanOrEqual(0);
      expect(at.y - point.y).toBeLessThanOrEqual(20);
      if (flat <= 0.3) expect(at.x - point.x).toBeGreaterThanOrEqual(8);
    }
    expect(nameAt({ ...way, flat: 0.5 }).scale).toBeCloseTo(1.125);
  });

  it('bows a slide round its hub where the straight slide would pass over it, and nowhere else', () => {
    const clear = 14 + HUB_CLEAR;
    // Eigenvalues: below-left of MA 242 in the act, above-right on its seat.
    const a = { x: -28, y: 32 }, b = { x: 30, y: -45 };
    let nearest = Infinity;
    for (let f = 0; f <= 1.0001; f += 0.02) {
      const off = bowAt(a, b, clear, f);
      const p = { x: a.x + (b.x - a.x) * f + off.x, y: a.y + (b.y - a.y) * f + off.y };
      nearest = Math.min(nearest, Math.hypot(p.x, p.y));
    }
    expect(nearest).toBeGreaterThan(Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y), clear) - 3);
    // Round the side its name hangs on: below and right.
    const mid = bowAt(a, b, clear, 0.5);
    expect(mid.x + mid.y).toBeGreaterThan(0);
    // Still where it starts and lands; no bow for a slide that keeps clear.
    expect(bowAt(a, b, clear, 0)).toEqual({ x: 0, y: 0 });
    expect(bowAt(a, b, clear, 1)).toEqual({ x: 0, y: 0 });
    expect(bowAt({ x: 120, y: 0 }, { x: 0, y: 120 }, clear, 0.5)).toEqual({ x: 0, y: 0 });
  });

  it('uncovers the rail as one sequence in reading order, each block as the card passes its left edge', () => {
    // Blocks starting at: the label, the heading, the chip, the steps and their lines; the card lands at 566.
    const lefts = [72, 72, 72, 72, 100, 72, 100, 72, 100, 72, 100];
    const gates = railGates(lefts, 566);
    expect(handOffAt(gates[0]).left * 566).toBeGreaterThanOrEqual(72 + RAIL_CLEAR);
    expect(handOffAt(gates[0] - 0.004).left * 566).toBeLessThan(72 + RAIL_CLEAR);
    // The column fills behind the card: no long-empty column.
    expect(gates[0]).toBeLessThan(0.1);
    expect(railShown(0.32, gates[gates.length - 1])).toBe(1);
    for (let i = 0; i < lefts.length; i++) {
      expect(railShown(gates[i] - 0.001, gates[i])).toBe(0);
      if (i) expect(gates[i] - gates[i - 1]).toBeGreaterThanOrEqual(RAIL_STEP - 1e-9);
      expect(handOffAt(gates[i]).left * 566).toBeGreaterThanOrEqual(lefts[i] + RAIL_CLEAR);
    }
    // A block the card never passes waits for the left edge's end.
    expect(edgePasses(600, 566)).toBe(LEFT[1]);
  });

  it('re-enters from below with no seats: the card is not drawn, the real graph shows', () => {
    const card = cardClock();
    card.reset(0);
    for (const h of [0.99, 0.92, 0.8, 0.7, CROSS[0], UNSEATED[1]]) {
      expect(card.at({ act: handOffAt(h).act, h, seats: false, ready: false, whole: true, now: 0 })).toBe(0);
    }
    // Before the landing it is the stand-in card, whole.
    expect(card.at({ act: 1, h: 0.3, seats: false, ready: false, whole: true, now: 0 })).toBe(1);
  });

  it('re-enters from below with seats: the graph moves home alone past the crossfade, the card rises on its own clock before it', () => {
    const card = cardClock();
    card.reset(0);
    const at = (now: number, ready: boolean, h: number) => card.at({ act: handOffAt(h).act, h, seats: true, ready, whole: !ready, now });
    // Past the crossfade the scroll draws no card: the real graph finishes its own move.
    expect(at(0, false, 0.92)).toBe(0);
    expect(at(16, false, CROSS[1])).toBe(0);
    expect(card.busy()).toBe(false);
    // Into the crossfade before it is at rest: the card fades in whole on its own clock, never cut in.
    const first = at(32, false, 0.75);
    expect(first).toBeCloseTo(handOffAt(0.75).act, 5);
    expect(card.busy()).toBe(true);
    expect(at(32 + RISE_MS / 2, false, 0.75)).toBeGreaterThan(first);
    expect(at(32 + RISE_MS / 2, false, 0.75)).toBeLessThan(1);
    expect(at(32 + RISE_MS, false, 0.75)).toBe(1);
    expect(card.busy()).toBe(false);
    // At rest: back to the scroll's value, eased.
    expect(at(500, true, 0.92)).toBe(1);
    expect(card.busy()).toBe(true);
    expect(at(500 + RELEASE_MS / 2, true, 0.92)).toBeCloseTo(0.5, 1);
    expect(at(500 + RELEASE_MS, true, 0.92)).toBe(0);
    expect(card.busy()).toBe(false);
    // Mid-zone, a graph not at rest only stops the card fading further.
    card.reset(1);
    expect(card.at({ act: 0.6, h: 0.7, seats: true, ready: true, whole: false, now: 0 })).toBe(0.6);
    expect(card.at({ act: 0.3, h: 0.75, seats: true, ready: false, whole: false, now: 10 })).toBe(0.6);
  });

  it('shows the scope line only near the end, and never under the moving card', () => {
    expect(scopeShown(0.8, 700, 840)).toBe(0);
    expect(scopeShown(1, 900, 840)).toBe(0);
    expect(scopeShown(1, 830, 840)).toBe(1);
    expect(scopeShown(0.95, 830, 840)).toBeCloseTo(0.5);
  });

  it('pins act and stage together for one zone, on the windows the stage pins on', () => {
    expect(FRAME_QUERY).toBe(PIN_QUERY);
    expect(FRAME_RUNWAY).toContain(`[@media${PIN_QUERY.replace(/: /g, ':').replace(/ /g, '_')}_and_(prefers-reduced-motion:no-preference)]:h-[${215 + FRAME_ZONE * 100}vh]`);
    expect(FRAME_RUNWAY).toContain('motion-safe:md:h-[215vh]');
    const section = Number(TRACK_HEIGHT.match(/h-\[(\d+)vh\]/)![1]);
    expect(ZONE_TRACK.split(' ').sort()).toEqual([`-mt-[${FRAME_ZONE * 100}vh]`, `h-[${section + FRAME_ZONE * 100}vh]`]);
    expect(PIN_PULL_UP).toBe('motion-safe:-mt-[100vh]');
  });
});
