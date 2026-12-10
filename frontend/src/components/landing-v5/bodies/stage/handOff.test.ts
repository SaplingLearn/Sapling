/**
 * The act's hand-off to the stage (useHandOff, handOffTimeline,
 * handOffCard, the engine's handOff), without a browser: on the stacked
 * page the stage whole as it rises; on the
 * pinned one one clock and one curve: the card closes onto the frame while
 * every point goes straight onto its seat and the act's turn runs on to
 * rest, each channel with one speed peak; a statement is always up; the
 * card gives way in one frame; the clock glides every input; and the
 * zone's CSS twins agree.
 */
import { describe, expect, it } from 'vitest';
import { ACT_TURN, CODE_TUCK, LEAD_X, codeAt, leadOf, nameAt, paceOf } from '@/lib/landing/engine/constellation/handOff';
import { FRAME_RUNWAY } from '../../kit/Constellation';
import { FRAME_BEATS_VH, FRAME_QUERY, FRAME_ZONE, HANDOFF_BEATS, PHONE_ZONE, SETTLE_AT, beatShown } from '../../kit/constellationBeats';
import { DAMPED, MAX_RATE, TAU, UNSEATED, cardShown, follow } from './handOffCard';
import {
  CARD_GONE, CHROME, CROSS, GATE_CLEAR, MOVE, SWAP, TURN_RATE, clipAt, gateAt, handOffAt, insetOf, landingBox, lead, stackedShownAt, turnAt, wordsAt,
} from './handOffTimeline';
import { PIN_PULL_UP, ZONE_TRACK } from './pinnedParts';
import { TRACK_HEIGHT } from './steps';
import { PIN_QUERY } from './usePinnedLoop';

const N = 200;
const samples = (n = N) => Array.from({ length: n + 1 }, (_, i) => i / n);
type Box = { left: number; top: number; width: number; height: number };
const inside = (a: Box, b: Box, slack = 0.5) =>
  a.left >= b.left - slack && a.top >= b.top - slack && a.left + a.width <= b.left + b.width + slack && a.top + a.height <= b.top + b.height + slack;

/** How many separate peaks a channel's speed has over the zone (sampled at
 *  N + 1 points; a run of equal speeds is one point). */
function speedPeaks(at: (s: number) => number): number {
  const xs = samples();
  const v = xs.slice(1).map((s, i) => Math.abs(at(s) - at(xs[i])));
  const runs = v.filter((x, i) => i === 0 || Math.abs(x - v[i - 1]) > 1e-12);
  let peaks = 0;
  runs.forEach((x, i) => {
    if (x > 1e-9 && (i === 0 || x > runs[i - 1]) && (i === runs.length - 1 || x > runs[i + 1])) peaks++;
  });
  return peaks;
}

/** Windows that pin and their frames as the pinned stage lays them out
 *  (measured; the card lands on the whole frame). */
const WINDOWS = [
  { view: { width: 1440, height: 900 }, frame: { left: 565, top: 100, width: 715, height: 731 } },
  { view: { width: 1728, height: 1117 }, frame: { left: 676, top: 112, width: 868, height: 820 } },
  { view: { width: 1288, height: 800 }, frame: { left: 520, top: 100, width: 640, height: 636 } },
].map((w) => ({ ...w, card: landingBox(w.frame) }));

describe('the stacked hand-off', () => {
  it('marks where the act’s title card has gone, and draws the stage whole as it rises', () => {
    const card = HANDOFF_BEATS.length - 1;
    expect(beatShown(HANDOFF_BEATS[card], card, 1, CARD_GONE)).toBe(0);
    expect(beatShown(HANDOFF_BEATS[card], card, 1, CARD_GONE - 0.01)).toBeGreaterThan(0);
    // The act's rising ground carries its caption up before the stage, so
    // the stage never waits on the card: one statement is always up.
    for (const t of [0, 0.7, 0.8, 0.9, CARD_GONE - 0.001, CARD_GONE, 1]) expect(stackedShownAt(t, 1)).toBe(1);
  });
});

describe('the frame hand-off', () => {
  it('runs on one curve, still where it starts and where it lands', () => {
    expect(handOffAt(0)).toMatchObject({ e: 0, left: 0, turn: 0, ground: 1, parts: 1, fillers: 0, names: 1, paper: 0, chrome: 0, card: 1 });
    expect(handOffAt(1)).toMatchObject({ e: 1, left: 1, ground: 0, parts: 0, fillers: 1, names: 0, paper: 1, chrome: 1, card: 0 });
    let last = -1;
    for (const s of samples()) {
      const { e } = handOffAt(s);
      expect(e).toBeGreaterThanOrEqual(last);
      last = e;
    }
    expect(handOffAt(MOVE[0] + 0.005).e).toBeLessThan(0.001);
    expect(1 - handOffAt(MOVE[1] - 0.005).e).toBeLessThan(0.001);
  });

  it('gives every channel exactly one speed peak: no pause, no second push', () => {
    const view = WINDOWS[0].view, card = WINDOWS[0].card;
    const clip = (s: number) => clipAt(view, card, handOffAt(s).e);
    const channels: Record<string, (s: number) => number> = {
      e: (s) => handOffAt(s).e,
      turn: (s) => turnAt(s),
      left: (s) => clip(s).left,
      top: (s) => clip(s).top,
      right: (s) => clip(s).left + clip(s).width,
      bottom: (s) => clip(s).top + clip(s).height,
      straight: (s) => paceOf(1, handOffAt(s).e).x,
      named: (s) => paceOf(LEAD_X, handOffAt(s).e).x,
      fillers: (s) => handOffAt(s).fillers,
      names: (s) => handOffAt(s).names,
      ground: (s) => handOffAt(s).ground,
      chrome: (s) => handOffAt(s).chrome,
    };
    for (const [name, at] of Object.entries(channels)) expect([name, speedPeaks(at)]).toEqual([name, 1]);
  });

  it('runs the act’s turn on at its own speed, slowing evenly to rest as the move lands', () => {
    // The act turns ACT_TURN over its beats, FRAME_BEATS_VH of scroll; a
    // zone is FRAME_ZONE screens.
    expect(TURN_RATE).toBeCloseTo((ACT_TURN * FRAME_ZONE * 100) / FRAME_BEATS_VH, 12);
    expect(turnAt(1e-4) / 1e-4).toBeCloseTo(TURN_RATE, 3);
    expect(turnAt(MOVE[1])).toBeCloseTo((TURN_RATE * MOVE[1]) / 2, 12);
    expect(turnAt(1)).toBe(turnAt(MOVE[1]));
    let last = -1;
    for (const s of samples()) {
      expect(turnAt(s)).toBeGreaterThanOrEqual(last);
      last = turnAt(s);
    }
    // The act's own motion has settled before its last beat ends, slowly
    // enough that a full lean (0.16 rad) unwinds no faster, at its
    // smoothstep's peak, than the scroll's own turn: no turning back.
    expect(SETTLE_AT[1]).toBeLessThan(1);
    expect((ACT_TURN * (SETTLE_AT[1] - SETTLE_AT[0])) / 1.5).toBeGreaterThan(0.16);
  });

  it('closes the card round the frame, its leading left edge never faster than 1.75 px per px of scroll, the others 1.45, landing 1 px inside it', () => {
    for (const { view, frame, card } of WINDOWS) {
      const zone = FRAME_ZONE * view.height;
      let last = clipAt(view, card, 0);
      for (const s of samples(400).slice(1)) {
        const clip = clipAt(view, card, handOffAt(s).e);
        expect(inside(card, clip)).toBe(true);
        const step = Math.max(
          Math.abs(clip.top - last.top),
          Math.abs(clip.left + clip.width - last.left - last.width), Math.abs(clip.top + clip.height - last.top - last.height),
        );
        expect(step / (zone / 400)).toBeLessThanOrEqual(1.45);
        // The left edge leads (LEAD_POW) to clear the rail's column early.
        expect(Math.abs(clip.left - last.left) / (zone / 400)).toBeLessThanOrEqual(1.75);
        last = clip;
      }
      const landed = clipAt(view, card, 1);
      for (const k of ['left', 'top', 'width', 'height'] as const) expect(landed[k]).toBeCloseTo(card[k], 6);
      expect(card.left).toBe(frame.left + 1);
    }
    expect(lead(0)).toBe(0);
    expect(lead(1)).toBe(1);
  });

  it('takes each point straight onto its seat; a named concept’s x leads, one way on each axis', () => {
    expect(leadOf(true, true)).toBe(1);
    expect(leadOf(false, false)).toBe(1);
    expect(leadOf(false, true)).toBe(LEAD_X);
    for (const f of samples(20)) {
      const p = paceOf(1, f);
      expect(p.x).toBeCloseTo(p.y, 12);
      const q = paceOf(LEAD_X, f);
      expect(q.x).toBeGreaterThanOrEqual(q.y - 1e-12);
      expect(q.y).toBe(f);
    }
  });

  it('tucks a course’s code under its hub first, round the disc, never over it', () => {
    const hub = { x: 0, y: 0 }, own = { ...hub, r: 19 };
    const label = { x: 0, y: 32, size: 13, width: 62 };
    const width = 56, height = 18;
    for (const flat of samples(100)) {
      const at = codeAt({ at: hub, reach: 43, flat, label, own, scale: label.width / width, width });
      const hw = (width * at.scale) / 2, hh = height / 2;
      const dx = Math.max(Math.abs(at.x) - hw, 0), dy = Math.max(Math.abs(at.y) - hh, 0);
      expect(Math.hypot(dx, dy)).toBeGreaterThan(own.r);
    }
    expect(codeAt({ at: hub, reach: 43, flat: 0, label, own, scale: 1.1, width })).toEqual({ x: 43 + width / 2, y: 0, shift: -50, scale: 1 });
    const tucked = codeAt({ at: hub, reach: 43, flat: CODE_TUCK[1], label, own, scale: 1.1, width });
    expect(tucked.x).toBeCloseTo(0, 9);
    expect(tucked.y).toBeCloseTo(32, 9);
  });

  it('takes a concept’s name the real graph draws onto it with its point, and leaves the others beside theirs', () => {
    const way = { at: { x: 200, y: 300 }, reach: 20, scale: 1.25, label: { x: 700, y: 512, size: 20 }, own: { x: 700, y: 500, r: 8 } };
    expect(nameAt({ ...way, flat: 0.4, label: undefined })).toEqual({ x: 220, y: 300, shift: 0, scale: 1 });
    // A drawn name starts centred just past its point: its left edge at `reach`.
    expect(nameAt({ ...way, flat: 0 })).toEqual({ x: 220, y: 300, shift: -50, scale: 1 });
    expect(nameAt({ ...way, flat: 0, width: 40 })).toEqual({ x: 240, y: 300, shift: -50, scale: 1 });
    const landed = nameAt({ ...way, at: { x: 700, y: 500 }, flat: 1 });
    expect(landed).toEqual({ x: 700, y: 512, shift: -50, scale: 1.25 });
    // On the way it goes round its point on an arc, never over its disc.
    for (const flat of samples(20)) {
      const n = nameAt({ ...way, flat });
      expect(Math.hypot(n.x - way.at.x, n.y - way.at.y)).toBeGreaterThan(way.own.r);
    }
  });

  it('starts a name that stood on its point’s left in the act from there', () => {
    const way = { at: { x: 200, y: 300 }, reach: 20, scale: 1.25, label: { x: 700, y: 512, size: 20 }, own: { x: 700, y: 500, r: 8 }, flip: 1 };
    // Right-aligned just short of its point.
    expect(nameAt({ ...way, flat: 0.4, label: undefined })).toEqual({ x: 180, y: 300, shift: -100, scale: 1 });
    // Centred as far left as it stood right: its right edge at `reach`.
    expect(nameAt({ ...way, flat: 0, width: 40 })).toEqual({ x: 160, y: 300, shift: -50, scale: 1 });
    expect(nameAt({ ...way, at: { x: 700, y: 500 }, flat: 1 })).toEqual({ x: 700, y: 512, shift: -50, scale: 1.25 });
    for (const flat of samples(20)) {
      const n = nameAt({ ...way, flat });
      expect(Math.hypot(n.x - way.at.x, n.y - way.at.y)).toBeGreaterThan(way.own.r);
    }
  });

  it('hands the words over at the gate the card’s edge sets: a statement always up, nothing partly under the card', () => {
    for (const { view, card } of WINDOWS) {
      const right = card.left - 90;
      const g = gateAt(right, card.left);
      expect(clipAt(view, card, handOffAt(g).e).left).toBeGreaterThanOrEqual(right + GATE_CLEAR - 0.01);
      expect(clipAt(view, card, handOffAt(g - 0.002).e).left).toBeLessThan(right + GATE_CLEAR);
      for (const s of samples()) {
        const w = wordsAt(s, g);
        expect(Math.max(w.heading, w.caption)).toBeGreaterThanOrEqual(0.6);
        // The heading never comes in under the card; the rest of the rail
        // only once the caption over it has gone.
        if (w.heading > 0) expect(clipAt(view, card, handOffAt(s).e).left).toBeGreaterThanOrEqual(right + GATE_CLEAR - 0.01);
        if (w.rail > 0) expect(w.caption).toBe(0);
      }
      expect(wordsAt(CHROME[0], g).rail).toBe(1);
    }
    expect(gateAt(10_000, 566)).toBe(MOVE[1]);
  });

  it('gives the card way in one frame after the move, then brings the chrome in on the real frame', () => {
    expect(SWAP).toBeGreaterThan(MOVE[1]);
    expect(CHROME[0]).toBeGreaterThan(SWAP);
    expect(handOffAt(SWAP).chrome).toBe(0);
    expect(handOffAt(CHROME[1]).chrome).toBe(1);
    expect(CHROME[1]).toBeLessThan(1);
    expect(CROSS).toEqual([SWAP, SWAP]);
    for (const s of samples()) expect(handOffAt(s).card).toBe(s < SWAP ? 1 : 0);
    expect(cardShown(SWAP - 1e-6, true)).toBe(1);
    expect(cardShown(SWAP, true)).toBe(0);
    // Without seats the card fades off, the same way up and down.
    expect(cardShown(UNSEATED[0], false)).toBe(1);
    expect(cardShown(UNSEATED[1], false)).toBe(0);
    expect(cardShown((UNSEATED[0] + UNSEATED[1]) / 2, false)).toBeCloseTo(0.5, 6);
  });

  it('glides every input: damped once, capped, still once there, the scroll’s share far outside the zone', () => {
    // One 120 px notch on a 900 px zone, frame by frame at 60 fps.
    let s = 0.3, frames = 0;
    const steps: number[] = [];
    while (s !== 0.3 + 120 / 900 && frames < 200) {
      const next = follow(s, 0.3 + 120 / 900, 1 / 60);
      steps.push(next - s);
      s = next;
      frames++;
    }
    expect(frames).toBeGreaterThanOrEqual(10);
    expect(Math.max(...steps)).toBeLessThanOrEqual(MAX_RATE / 60 + 1e-12);
    // An End key from the zone's start still plays the move over a second.
    let t = 0, n = 0;
    while (t < 1 && n < 400) {
      t = follow(t, 1.2, 1 / 60);
      n++;
    }
    expect(n / 60).toBeGreaterThanOrEqual(1 / MAX_RATE - 0.02);
    expect(follow(0.4, DAMPED[1] + 0.1, 1 / 60)).toBe(1);
    expect(follow(0.4, DAMPED[0] - 0.1, 1 / 60)).toBe(0);
    expect(follow(0.4, 0.7, 0)).toBe(0.7);
    expect(TAU).toBeLessThan(0.1);
  });

  it('clips the act’s card to the clip, its corners the frame’s once landed', () => {
    const view = { width: 1440, height: 900 };
    const card = landingBox(WINDOWS[0].frame);
    expect(insetOf(clipAt(view, card, 0), view, 0)).toBe('inset(0.0px 0.0px 0.0px 0.0px round 0.0px)');
    expect(insetOf(clipAt(view, card, 1), view, 21)).toBe('inset(101.0px 161.0px 70.0px 566.0px round 21.0px)');
    // Until it lands it covers the whole frame, its border included.
    for (const e of [0, 0.3, 0.6, 0.9, 0.99]) {
      const c = clipAt(view, card, e);
      const f = WINDOWS[0].frame;
      expect(c.left).toBeLessThan(f.left + 1);
      expect(c.top).toBeLessThan(f.top + 1);
      expect(c.left + c.width).toBeGreaterThan(f.left + f.width - 1);
      expect(c.top + c.height).toBeGreaterThan(f.top + f.height - 1);
    }
  });

  it('pins act and stage together for one zone, on the windows the stage pins on', () => {
    expect(FRAME_QUERY).toBe(PIN_QUERY);
    expect(FRAME_RUNWAY).toContain(`[@media${PIN_QUERY.replace(/: /g, ':').replace(/ /g, '_')}_and_(prefers-reduced-motion:no-preference)]:h-[${215 + FRAME_ZONE * 100}vh]`);
    // Elsewhere the short runway (180svh, 215vh) and PHONE_ZONE more, for the hand-off in place.
    expect(FRAME_RUNWAY).toContain(`motion-safe:h-[${180 + PHONE_ZONE * 100}svh]`);
    expect(FRAME_RUNWAY).toContain(`motion-safe:md:h-[${215 + PHONE_ZONE * 100}vh]`);
    // The beats play over the runway less the window and the zone.
    expect(FRAME_BEATS_VH).toBe(215 + FRAME_ZONE * 100 - 100 - FRAME_ZONE * 100);
    const section = Number(TRACK_HEIGHT.match(/h-\[(\d+)vh\]/)![1]);
    expect(ZONE_TRACK.split(' ').sort()).toEqual([`-mt-[${FRAME_ZONE * 100}vh]`, `h-[${section + FRAME_ZONE * 100}vh]`]);
    expect(PIN_PULL_UP).toBe('motion-safe:-mt-[100vh]');
  });
});
