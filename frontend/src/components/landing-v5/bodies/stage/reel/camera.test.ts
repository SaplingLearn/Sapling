import { describe, expect, it } from 'vitest';
import { CALM, HOME, PAGE, WHOLE_FROM, cameraAt, cornerFor, follow, homeFor, lensFor, reframe, settleOn, shiftFor, type Lens, type Shot } from './camera';

/** A phone's frame (390 px window, 22 px gutters, 3:4) and a laptop's. */
const PHONE = lensFor(346, 461);
const LAPTOP = lensFor(930, 620);

/** Runs the camera at 60 frames a second for `seconds`. */
function run(lens: Lens, shot: Shot, seconds: number, from = cameraAt(homeFor(lens))) {
  const steps = Math.round(seconds * 60);
  let farthest = 0;
  for (let i = 0; i < steps; i++) {
    follow(from, lens, shot, 1 / 60);
    farthest = Math.max(farthest, from.at.x);
  }
  return { camera: from, farthest };
}

describe('the recording’s lens', () => {
  it('shows the whole window, scaled to the frame, from a tablet’s frame up', () => {
    expect(LAPTOP).toEqual({ zoom: 930 / PAGE.w, w: PAGE.w, h: PAGE.h, follows: false });
    const tablet = lensFor(704, 469);
    expect(tablet.follows).toBe(false);
    expect(tablet.zoom).toBeCloseTo(704 / PAGE.w);
    // The frame at which following starts.
    expect(lensFor(Math.ceil(WHOLE_FROM * PAGE.w), 400).follows).toBe(false);
    expect(lensFor(Math.floor(WHOLE_FROM * PAGE.w) - 1, 400).follows).toBe(true);
  });

  it('follows on a phone’s frame, at more than twice the size the whole window would be drawn', () => {
    expect(PHONE.follows).toBe(true);
    expect(PHONE.zoom).toBeGreaterThan(2 * (346 / PAGE.w));
    // The app's 13 px body type is drawn at 7.5 px or more (it was 3.3).
    expect(13 * PHONE.zoom).toBeGreaterThanOrEqual(7.5);
    // What shows is what fills the frame.
    expect(PHONE.w * PHONE.zoom).toBeCloseTo(346);
    expect(PHONE.h * PHONE.zoom).toBeCloseTo(461);
  });

  it('frames the same picture on every phone, and never more than the window', () => {
    for (const width of [300, 320, 346, 366]) expect(lensFor(width, (width * 4) / 3).w).toBeCloseTo(PHONE.w, 0);
    for (const width of [200, 276, 386, 500, 615]) {
      const lens = lensFor(width, (width * 4) / 3);
      expect(lens.zoom).toBeGreaterThanOrEqual(0.5);
      expect(lens.w).toBeLessThanOrEqual(PAGE.w);
      expect(lens.h).toBeLessThanOrEqual(PAGE.h);
    }
  });

  it('always fills its frame, however wide the portrait frame is', () => {
    // 3:4 frames from the narrowest phone to the last width before a
    // tablet's 3:2 (a 639 px window: a folding phone opened).
    for (const width of [200, 276, 346, 451, 452, 520, 595]) {
      const height = (width * 4) / 3;
      const lens = lensFor(width, height);
      expect(lens.w * lens.zoom, `${width} wide`).toBeCloseTo(width);
      expect(lens.h * lens.zoom, `${width} tall`).toBeCloseTo(height);
    }
    // Up to a 451 px frame that is the phone's scale; wider, it grows.
    expect(lensFor(451, (451 * 4) / 3).zoom).toBeCloseTo(0.66);
    expect(lensFor(595, (595 * 4) / 3).zoom).toBeCloseTo(((595 * 4) / 3) / PAGE.h);
  });

  it('draws nothing until the frame is measured', () => {
    expect(lensFor(0, 0).zoom).toBe(0);
    expect(lensFor(0, 0).follows).toBe(false);
  });
});

describe('the recording’s camera', () => {
  it('starts on the greeting, past the sidebar’s rail', () => {
    expect(homeFor(PHONE)).toEqual(HOME);
    expect(shiftFor(PHONE, HOME)).toBe(`${(-HOME.x * PHONE.zoom).toFixed(2)}px 0.00px`);
  });

  it('never shows past the window’s edges', () => {
    expect(cornerFor(PHONE, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(cornerFor(PHONE, { x: 5000, y: 5000 })).toEqual({ x: PAGE.w - PHONE.w, y: PAGE.h - PHONE.h });
    const { camera } = run(PHONE, { kind: 'pointer', at: { x: PAGE.w, y: PAGE.h } }, 4);
    expect(camera.at.x).toBeLessThanOrEqual(PAGE.w - PHONE.w + 0.01);
    expect(camera.at.y).toBeLessThanOrEqual(PAGE.h - PHONE.h + 0.01);
  });

  it('stays still while the pointer moves inside the calm box', () => {
    const corner = { x: 300, y: 100 };
    const centre = { x: corner.x + PHONE.w / 2, y: corner.y + PHONE.h / 2 };
    const near = { x: centre.x + PHONE.w * CALM.x * 0.9, y: centre.y - PHONE.h * CALM.y * 0.9 };
    expect(settleOn(PHONE, corner, near)).toEqual(corner);
  });

  it('moves just far enough to bring the pointer back to the calm box’s edge', () => {
    const corner = { x: 300, y: 100 };
    const pointer = { x: corner.x + PHONE.w / 2 + PHONE.w * CALM.x + 80, y: corner.y + PHONE.h / 2 };
    expect(settleOn(PHONE, corner, pointer)).toEqual({ x: corner.x + 80, y: corner.y });
  });

  it('reaches a new framing in about a second, without overshooting it', () => {
    const shot: Shot = { kind: 'pointer', at: { x: 1000, y: 300 } };
    const goal = settleOn(PHONE, homeFor(PHONE), shot.at);
    // The pointer's own glides take 1.1 s; the camera is all but there
    // with it (a dozen px of 540 to go) and there within the hold after.
    const { camera, farthest } = run(PHONE, shot, 1.1);
    expect(goal.x - HOME.x).toBeGreaterThan(500);
    expect(Math.abs(camera.at.x - goal.x)).toBeLessThan(14);
    expect(farthest).toBeLessThanOrEqual(goal.x + 0.01);
    // And it comes to rest there.
    run(PHONE, shot, 2, camera);
    expect(camera.at.x).toBeCloseTo(goal.x, 1);
    expect(Math.abs(camera.speed.x)).toBeLessThan(0.1);
  });

  it('holds a pane’s middle in the picture’s middle, so its lines show whole', () => {
    // The tutor's conversation, laid out as wide as the picture.
    const middle = 700;
    const { camera } = run(PHONE, { kind: 'pane', middle, at: { x: 900, y: 560 } }, 3);
    expect(camera.at.x).toBeCloseTo(middle - PHONE.w / 2, 0);
    // A pane at the window's edge is framed as far as the window goes.
    const edge = run(PHONE, { kind: 'pane', middle: 1300, at: { x: 1200, y: 400 } }, 3);
    expect(edge.camera.at.x).toBeCloseTo(PAGE.w - PHONE.w, 0);
  });

  it('goes home when the pointer rests, so the loop has no seam', () => {
    const away = cameraAt({ x: PAGE.w - PHONE.w, y: PAGE.h - PHONE.h });
    const { camera } = run(PHONE, { kind: 'home' }, 1.7, away);
    expect(Math.abs(camera.at.x - HOME.x)).toBeLessThan(4);
    expect(Math.abs(camera.at.y - HOME.y)).toBeLessThan(4);
  });

  it('keeps its place, inside the window, when the frame is resized', () => {
    const camera = cameraAt({ x: PAGE.w - PHONE.w, y: PAGE.h - PHONE.h });
    const wider = lensFor(560, 373);
    reframe(camera, wider);
    expect(camera.at.x).toBeCloseTo(PAGE.w - wider.w);
    expect(camera.goal.x).toBeCloseTo(PAGE.w - wider.w);
    expect(camera.at.y).toBeLessThanOrEqual(PAGE.h - wider.h);
  });

  it('survives a long frame (a tab that slept)', () => {
    const camera = cameraAt(homeFor(PHONE));
    follow(camera, PHONE, { kind: 'pointer', at: { x: 1200, y: 800 } }, 0.1);
    follow(camera, PHONE, { kind: 'pointer', at: { x: 1200, y: 800 } }, 0.1);
    expect(Number.isFinite(camera.at.x) && Number.isFinite(camera.at.y)).toBe(true);
    expect(camera.at.x).toBeLessThanOrEqual(PAGE.w - PHONE.w);
  });
});
