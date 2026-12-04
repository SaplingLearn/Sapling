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
import { nameAt } from '@/lib/landing/engine/constellation/handOff';
import { FRAME_RUNWAY } from '../../kit/Constellation';
import { FRAME_QUERY, FRAME_ZONE, HANDOFF_BEATS, beatShown } from '../../kit/constellationBeats';
import { CARD_GONE, CROSS, GROUP, MOVE, SEAT, blockShown, clipAt, fitAt, handOffAt, insetOf, landingBox, scopeShown, stackedShownAt } from './handOffTimeline';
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

  it('stops the scene’s own motion before the picture moves, and lands the named points with the move', () => {
    for (const h of samples()) {
      const b = handOffAt(h);
      if (b.e > 0.05) expect(b.ambient).toBe(0);
      // The points slide onto their seats as the map travels, and are on
      // them when it lands; the fillers and the names the real graph does
      // not draw are gone well before.
      if (b.e >= 1) expect(b.flat).toBe(1);
      if (b.flat > 0) expect(b.e).toBeGreaterThan(0);
      if (b.e > 0.8) expect(b.fillers + b.names).toBe(0);
    }
    expect(SEAT[1]).toBe(MOVE[1]);
    // Each course is carried to its place before its points spread onto
    // their seats, so no point has to cross another course's.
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

  it('keeps the frame inside the card and the map inside the card, at every width that pins', () => {
    for (const { view, frame, act, seats } of WINDOWS) {
      const card = landingBox(frame);
      for (const h of samples()) {
        const { e } = handOffAt(h);
        const clip = clipAt(view, card, e);
        expect(inside(card, clip)).toBe(true);
        for (const spread of [undefined, 0.5, 1.4]) {
          const fit = fitAt(act, seats, frame, e, spread);
          const map = { left: act.left * fit.scale + fit.x, top: act.top * fit.scale + fit.y, width: act.width * fit.scale, height: act.height * fit.scale };
          expect(inside(map, clip)).toBe(true);
          // A course never shrinks only to grow again: the scale only ever
          // moves one way, and never past the act's own size.
          expect(fit.scale).toBeLessThanOrEqual(1);
        }
      }
      // It lands 1 px inside the frame, so the frame's own border shows,
      // its map fitted to its seats, whole.
      expect(clipAt(view, card, 1)).toEqual({ left: frame.left + 1, top: frame.top + 1, width: frame.width - 2, height: frame.height - 2 });
      const end = fitAt(act, seats, frame, 1);
      expect(inside({ left: act.left * end.scale + end.x, top: act.top * end.scale + end.y, width: act.width * end.scale, height: act.height * end.scale }, seats)).toBe(true);
      expect(fitAt(act, seats, frame, 0)).toEqual({ scale: 1, x: 0, y: 0 });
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
    expect(nameAt({ x: 200, y: 300 }, 20, fit, 0, undefined, 1)).toEqual({ x: 210, y: 300, shift: 0, scale: 1 });
    expect(nameAt({ x: 200, y: 300 }, 20, fit, 1, { x: 700, y: 500, size: 20 }, 1.25)).toEqual({ x: 700, y: 500, shift: -50, scale: 1.25 });
    expect(nameAt({ x: 200, y: 300 }, 20, fit, 0.5, { x: 700, y: 500, size: 20 }, 1.25)).toEqual({ x: 455, y: 400, shift: -25, scale: 1.125 });
  });

  it('shows a rail block only once the moving edge has passed all of its words', () => {
    // Words end at 300; the frame starts at 565.
    expect(blockShown(250, 300, 565)).toBe(0);
    expect(blockShown(300, 300, 565)).toBe(0);
    expect(blockShown(320, 300, 565)).toBeGreaterThan(0);
    expect(blockShown(340, 300, 565)).toBe(1);
    // Words that end right at the frame still come in by the time it lands.
    expect(blockShown(566, 565, 565)).toBe(1);
    for (let left = 0; left <= 565; left += 5) expect(blockShown(left, 300, 565)).toBeGreaterThanOrEqual(blockShown(left - 5, 300, 565));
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
