import { describe, expect, it } from 'vitest';
import { CALM, HOME, PAGE, SHELL, WHOLE_FROM, cameraAt, columnTop, cornerFor, follow, homeFor, lensFor, rangeFor, reframe, settleOn, shiftFor, showsFoot, underHead, type Lens, type Shot } from './camera';

/** A phone's frame (390 px window, 22 px gutters, 3:4) and a laptop's. */
const PHONE = lensFor(346, 461);
const LAPTOP = lensFor(930, 620);
/** A phone held sideways (568 by 320): a 3:2 frame as tall as the window allows. */
const SIDEWAYS = lensFor(413, 275);

/** The farthest right and down the phone's camera may stand: the page
 *  panel's right edge and foot, short of the shell's green round them. */
const FAR = { x: PAGE.w - SHELL - PHONE.w, y: PAGE.h - SHELL - PHONE.h };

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
    for (const width of [200, 276, 346, 443, 444, 520, 595]) {
      const height = (width * 4) / 3;
      const lens = lensFor(width, height);
      expect(lens.w * lens.zoom, `${width} wide`).toBeCloseTo(width);
      expect(lens.h * lens.zoom, `${width} tall`).toBeCloseTo(height);
    }
    // Up to a 443 px frame that is the phone's scale; wider, it grows.
    expect(lensFor(443, (443 * 4) / 3).zoom).toBeCloseTo(0.66);
    // What fills a taller frame is the page's panel, not the window: the
    // window's height took in the shell's green above the panel and under it.
    expect(lensFor(595, (595 * 4) / 3).zoom).toBeCloseTo(((595 * 4) / 3) / (PAGE.h - 2 * SHELL));
    expect(lensFor(595, (595 * 4) / 3).h).toBeCloseTo(PAGE.h - 2 * SHELL);
  });

  it('knows whether its picture reaches the page’s foot', () => {
    // A phone's does not: what stands on the foot (the graph's key, its
    // search and zoom) would show only cut, so the recording hides them.
    for (const [w, h] of [[276, 368], [346, 461], [386, 515], [413, 275]]) expect(showsFoot(lensFor(w, h)), `${w}`).toBe(false);
    expect(showsFoot(lensFor(520, (520 * 4) / 3))).toBe(true);
    expect(showsFoot(LAPTOP)).toBe(true);
  });

  it('draws nothing until the frame is measured', () => {
    expect(lensFor(0, 0).zoom).toBe(0);
    expect(lensFor(0, 0).follows).toBe(false);
  });
});

describe('the recording’s camera', () => {
  it('starts on the greeting, past the sidebar’s rail', () => {
    expect(homeFor(PHONE)).toEqual(HOME);
    expect(shiftFor(PHONE, HOME)).toBe(`${(-HOME.x * PHONE.zoom).toFixed(2)}px ${(-HOME.y * PHONE.zoom).toFixed(2)}px`);
  });

  it('never shows past the window’s edges', () => {
    expect(cornerFor(PHONE, { x: 0, y: 0 })).toEqual({ x: 0, y: SHELL });
    expect(cornerFor(PHONE, { x: 5000, y: 5000 })).toEqual(FAR);
    const { camera } = run(PHONE, { kind: 'pointer', at: { x: PAGE.w, y: PAGE.h } }, 4);
    expect(camera.at.x).toBeLessThanOrEqual(FAR.x + 0.01);
    expect(camera.at.y).toBeLessThanOrEqual(FAR.y + 0.01);
  });

  it('keeps inside the page’s panel: none of the shell’s green above it, right of it or under it', () => {
    // The app's page is a panel inside the sidebar's green, which shows for
    // SHELL px on three sides. A strip of it along the frame's edge read as
    // a stray green line (along the top at home, down the right side over
    // today's plan).
    expect(HOME.y).toBe(SHELL);
    for (const lens of [PHONE, SIDEWAYS, lensFor(300, 400), lensFor(595, 793)]) {
      const { x, y } = rangeFor(lens);
      expect(y[0], 'top').toBeGreaterThanOrEqual(Math.min(SHELL, (PAGE.h - lens.h) / 2) - 1e-9);
      expect(y[1] + lens.h, 'foot').toBeLessThanOrEqual(PAGE.h - y[0] + 1e-9);
      expect(x[1] + lens.w, 'right').toBeLessThanOrEqual(PAGE.w - SHELL + 1e-9);
      // The sidebar's side is open: the recording shows the rail opening.
      expect(x[0]).toBe(0);
      expect(homeFor(lens).y).toBe(y[0]);
    }
    // Wherever the pointer goes.
    for (const at of [{ x: 0, y: 0 }, { x: PAGE.w, y: 0 }, { x: PAGE.w, y: PAGE.h }, { x: 0, y: PAGE.h }]) {
      const { camera } = run(PHONE, { kind: 'pointer', at }, 4, cameraAt({ x: 400, y: 80 }));
      expect(camera.at.y).toBeGreaterThanOrEqual(SHELL - 0.01);
      expect(camera.at.y + PHONE.h).toBeLessThanOrEqual(PAGE.h - SHELL + 0.01);
      expect(camera.at.x + PHONE.w).toBeLessThanOrEqual(PAGE.w - SHELL + 0.01);
    }
  });

  it('centres a picture as tall as the window, and leaves the whole window’s picture alone', () => {
    const tall: Lens = { ...PHONE, h: PAGE.h - 10 };
    expect(rangeFor(tall).y).toEqual([5, 5]);
    // The tallest following picture is the panel, top to foot.
    expect(rangeFor(lensFor(595, 793)).y).toEqual([SHELL, SHELL]);
    const whole = lensFor(930, 620);
    expect(rangeFor(whole)).toEqual({ x: [0, 0], y: [0, 0] });
    expect(homeFor(whole)).toEqual({ x: 0, y: 0 });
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
    expect(edge.camera.at.x).toBeCloseTo(FAR.x, 0);
  });

  it('goes home when the pointer rests, so the loop has no seam', () => {
    const away = cameraAt({ x: PAGE.w - PHONE.w, y: PAGE.h - PHONE.h });
    const { camera } = run(PHONE, { kind: 'home' }, 1.7, away);
    expect(Math.abs(camera.at.x - HOME.x)).toBeLessThan(4);
    expect(Math.abs(camera.at.y - HOME.y)).toBeLessThan(4);
  });

  it('keeps its place, inside the window, when the frame is resized', () => {
    const camera = cameraAt({ ...FAR });
    const wider = lensFor(560, 373);
    reframe(camera, wider);
    expect(camera.at.x).toBeCloseTo(PAGE.w - SHELL - wider.w);
    expect(camera.goal.x).toBeCloseTo(PAGE.w - SHELL - wider.w);
    expect(camera.at.y).toBeLessThanOrEqual(PAGE.h - SHELL - wider.h);
  });

  it('survives a long frame (a tab that slept)', () => {
    const camera = cameraAt(homeFor(PHONE));
    follow(camera, PHONE, { kind: 'pointer', at: { x: 1200, y: 800 } }, 0.1);
    follow(camera, PHONE, { kind: 'pointer', at: { x: 1200, y: 800 } }, 0.1);
    expect(Number.isFinite(camera.at.x) && Number.isFinite(camera.at.y)).toBe(true);
    expect(camera.at.x).toBeLessThanOrEqual(PAGE.w - PHONE.w);
  });
});

describe('the camera at the window’s edges', () => {
  it('stops at an edge it is carried into, and loses its speed there', () => {
    // A goal that jumps nearer while the camera moves fast (a new beat, a
    // resize under way) used to carry it past the window.
    const right = cameraAt({ x: FAR.x - 2, y: FAR.y - 2 });
    right.speed = { x: 3000, y: 3000 };
    follow(right, PHONE, { kind: 'home' }, 1 / 60);
    expect(right.at).toEqual(FAR);
    expect(right.speed.x).toBeLessThanOrEqual(0);
    expect(right.speed.y).toBeLessThanOrEqual(0);

    const left = cameraAt({ x: 2, y: SHELL + 2 });
    left.speed = { x: -3000, y: -3000 };
    follow(left, PHONE, { kind: 'pointer', at: { x: 700, y: 500 } }, 1 / 60);
    expect(left.at).toEqual({ x: 0, y: SHELL });
    expect(left.speed.x).toBeGreaterThanOrEqual(0);
    expect(left.speed.y).toBeGreaterThanOrEqual(0);
  });

  it('then goes on to its goal from the edge', () => {
    const camera = cameraAt({ x: 2, y: 0 });
    camera.speed = { x: -3000, y: 0 };
    const { camera: after } = run(PHONE, { kind: 'home' }, 2, camera);
    expect(after.at.x).toBeCloseTo(HOME.x, 0);
  });
});

describe('a column shown whole (today’s cards, beside the graph)', () => {
  /** The cards' column on the page: its top and foot, and its middle. */
  const ROWS: [number, number] = [94, 819];
  /** The plan's own card in it, under the streak's (94 to 240). */
  const CARD: [number, number] = [258, 485];
  const MIDDLE = 1156;
  const plan: Shot = { kind: 'pane', middle: MIDDLE, at: { x: 1100, y: 420 }, rows: [ROWS, CARD] };

  it('starts the picture just above the first row, with every row inside it', () => {
    for (const lens of [PHONE, lensFor(276, 368), lensFor(386, 515)]) {
      const top = columnTop(lens, ROWS);
      expect(top, 'fits').not.toBeNull();
      expect(ROWS[0] - top!, 'room above').toBeGreaterThan(0);
      expect(ROWS[0] - top!, 'no more than a gap').toBeLessThanOrEqual(12);
      expect(top! + lens.h, 'foot').toBeGreaterThanOrEqual(ROWS[1]);
    }
    // The room to spare is shared: 22 px on a phone, 11 above and 11 under.
    expect(columnTop({ ...PHONE, h: 747 }, ROWS)).toBeCloseTo(83);
  });

  it('gives way to the pane’s own card in a picture too short for the column', () => {
    // A phone held sideways: the column is taller than the picture, the
    // plan's card is not. The picture starts in the gap above that card, so
    // its top edge does not run through the streak's card over it.
    expect(columnTop(SIDEWAYS, ROWS)).toBeNull();
    const top = columnTop(SIDEWAYS, CARD)!;
    expect(CARD[0] - top).toBeGreaterThan(0);
    expect(CARD[0] - top).toBeLessThanOrEqual(12);
    expect(top).toBeGreaterThan(240);
    expect(run(SIDEWAYS, plan, 3).camera.at.y).toBeCloseTo(top, 0);
  });

  it('is left to the pointer when nothing the pane stands in fits the picture', () => {
    const short: Lens = { ...SIDEWAYS, h: 200 };
    expect(columnTop(short, ROWS)).toBeNull();
    expect(columnTop(short, CARD)).toBeNull();
    const free = run(short, { kind: 'pane', middle: MIDDLE, at: { x: 1100, y: 420 } }, 3).camera;
    expect(run(short, plan, 3).camera.at.y).toBeCloseTo(free.at.y, 3);
  });

  it('is where the camera settles, whatever the pointer’s height and the page’s head', () => {
    const top = columnTop(PHONE, ROWS)!;
    expect(run(PHONE, plan, 3).camera.at.y).toBeCloseTo(top, 0);
    expect(run(PHONE, { kind: 'pane', middle: MIDDLE, at: { x: 1100, y: 700 }, rows: [ROWS, CARD] }, 3).camera.at.y).toBeCloseTo(top, 0);
    // The greeting is left of this picture: its rule does not move it.
    const held = run(PHONE, { kind: 'pane', middle: MIDDLE, at: { x: 1100, y: 420 }, rows: [ROWS, CARD], head: { foot: 144, right: 620 } }, 3).camera;
    expect(held.at.x).toBeGreaterThan(620);
    expect(held.at.y).toBeCloseTo(top, 0);
  });

  it('never leaves where the camera may stand', () => {
    const tallest = lensFor(595, 793);
    expect(columnTop(tallest, ROWS)).toBe(SHELL);
  });
});

describe('a page’s head (the dashboard’s greeting and quote)', () => {
  const HEAD = 144;
  /** The head as the recording measures it: its foot, and its right edge. */
  const BOX = { foot: HEAD, right: 704 };

  /** A subject well down the page. */
  const LOW = 600;

  it('shows whole or not at all', () => {
    expect(underHead(PHONE, SHELL, HEAD, LOW)).toBe(SHELL);
    expect(underHead(PHONE, SHELL + 1, HEAD, LOW)).toBe(HEAD);
    expect(underHead(PHONE, 100, HEAD, LOW)).toBe(HEAD);
    expect(underHead(PHONE, HEAD, HEAD, LOW)).toBe(HEAD);
    expect(underHead(PHONE, 300, HEAD, LOW)).toBe(300);
  });

  it('never asks for a picture past the window’s foot', () => {
    // A picture nearly as tall as the window has less room under the head
    // than the head is deep.
    const tall: Lens = { ...PHONE, h: PAGE.h - 100 };
    expect(underHead(tall, 60, HEAD, LOW)).toBe(100 - SHELL);
  });

  it('shows whole when hiding it would leave the subject against the picture’s top edge', () => {
    // A phone held sideways: a short picture, and a button just under the head.
    expect(underHead(SIDEWAYS, 30, HEAD, HEAD + 20)).toBe(SHELL);
    expect(underHead(SIDEWAYS, 30, HEAD, HEAD + SIDEWAYS.h * 0.15 - 1)).toBe(SHELL);
    expect(underHead(SIDEWAYS, 30, HEAD, HEAD + SIDEWAYS.h * 0.15)).toBe(HEAD);
    const button = { x: 800, y: HEAD + 20 };
    const { camera } = run(SIDEWAYS, { kind: 'pointer', at: button, head: BOX }, 3, cameraAt({ x: 300, y: 260 }));
    expect(camera.at.y).toBeCloseTo(SHELL, 0);
    // The button is in the picture, clear of both edges.
    expect(button.y - camera.at.y).toBeGreaterThan(SIDEWAYS.h * 0.15);
    expect(button.y - camera.at.y).toBeLessThan(SIDEWAYS.h * 0.85);
  });

  it('is not cut by a camera following the pointer to a concept under it', () => {
    // The pointer low enough to pull the camera off the top, not low
    // enough to clear the head: the picture's top edge would cut the quote.
    const pointer = { x: 900, y: PHONE.h / 2 + PHONE.h * CALM.y + 60 };
    const free = run(PHONE, { kind: 'pointer', at: pointer }, 3).camera;
    expect(free.at.y).toBeGreaterThan(1);
    expect(free.at.y).toBeLessThan(HEAD - 1);
    const held = run(PHONE, { kind: 'pointer', at: pointer, head: BOX }, 3).camera;
    expect(held.at.y).toBeCloseTo(HEAD, 0);
    // And the pointer is still in the picture.
    expect(pointer.y).toBeGreaterThan(held.at.y);
    expect(pointer.y).toBeLessThan(held.at.y + PHONE.h);
  });

  it('shows whole while the pointer is on it, and is left alone further down', () => {
    const top = run(PHONE, { kind: 'pointer', at: { x: 300, y: 60 }, head: BOX }, 3, cameraAt({ x: 64, y: HEAD })).camera;
    expect(top.at.y).toBeCloseTo(SHELL, 0);
    const low = { kind: 'pointer', at: { x: 700, y: 860 }, head: BOX } as const;
    expect(run(PHONE, low, 3).camera.at.y).toBeCloseTo(run(PHONE, { kind: 'pointer', at: low.at }, 3).camera.at.y, 3);
  });

  it('is no concern of a picture it is not in', () => {
    // The pointer far right, low enough to pull the camera off the top: the
    // head is left of the picture, which goes where the pointer takes it.
    const pointer = { x: 1300, y: PHONE.h / 2 + PHONE.h * CALM.y + 60 };
    const free = run(PHONE, { kind: 'pointer', at: pointer }, 3).camera;
    const held = run(PHONE, { kind: 'pointer', at: pointer, head: BOX }, 3).camera;
    expect(held.at.x).toBeGreaterThan(BOX.right);
    expect(held.at.y).toBeCloseTo(free.at.y, 3);
    expect(held.at.y).toBeLessThan(HEAD - 1);
  });

  it('holds for a pane too', () => {
    const pane = run(PHONE, { kind: 'pane', middle: 700, at: { x: 700, y: PHONE.h / 2 + PHONE.h * CALM.y + 60 }, head: BOX }, 3).camera;
    expect(pane.at.y).toBeCloseTo(HEAD, 0);
  });
});
