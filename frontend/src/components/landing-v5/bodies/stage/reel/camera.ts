/**
 * The app recording's camera (DashboardRecording), for a frame too small to
 * show the whole window.
 *
 * The recording is the app's own window, laid out at a laptop's size (1368
 * by 912). A wide frame shows all of it, scaled to the frame. A phone's
 * frame is about 350 px wide: the whole window in it is drawn at a quarter
 * of its size, its words 3 px tall, and nothing in it can be read. So a
 * narrow frame shows a part of the window instead, at about the size a
 * laptop's frame draws it, and moves over it the way a screen recording
 * made for a phone does: it starts on the greeting, follows the pointer to
 * the concept, the card, the tutor's reply, the sidebar and today's plan,
 * and comes back.
 *
 * The camera does not chase the pointer. It keeps the pointer inside a calm
 * box in the middle of the picture and moves only when the pointer leaves
 * that box, so a short move (one row to the next, the card's quizzes to its
 * Learn) leaves the picture still. What it does move, it moves on a
 * critically damped spring: no step in its speed, no overshoot.
 *
 * Pure, so the framing is tested without a page.
 */

export interface Point {
  x: number;
  y: number;
}

/** The window's size, in its own px. */
export const PAGE = { w: 1368, h: 912 } as const;

/** A frame draws the whole window while that leaves it at least this scale
 *  (a frame from about 616 px wide: tablets and up). Under it, it follows. */
export const WHOLE_FROM = 0.45;

/** Following, a frame shows this much of the window's width where it can,
 *  so every phone frames the same picture... */
const FOLLOW_SPAN = 560;
/** ...drawn no smaller than this and no larger than this (but always large
 *  enough to fill the frame's height: lensFor). */
const FOLLOW_ZOOM = { min: 0.5, max: 0.66 } as const;

export interface Lens {
  /** The scale the window is drawn at. */
  zoom: number;
  /** How much of the window shows, in the window's px. */
  w: number;
  h: number;
  /** Whether the camera moves over the window (a narrow frame). */
  follows: boolean;
}

/** The lens for a frame of this size (CSS px). A frame with no size yet has
 *  no lens (`zoom` 0): nothing is drawn until it is measured. */
export function lensFor(frameW: number, frameH: number): Lens {
  if (!(frameW > 0)) return { zoom: 0, w: PAGE.w, h: PAGE.h, follows: false };
  const fit = frameW / PAGE.w;
  if (fit >= WHOLE_FROM) return { zoom: fit, w: PAGE.w, h: PAGE.h, follows: false };
  const tall = frameH > 0 ? frameH : frameW;
  // Never smaller than fills the frame: a wide portrait frame (a folding
  // phone opened, a narrow tablet window) is taller than the window drawn
  // at the phone's scale, which left a bare band under it.
  const zoom = Math.max(Math.min(FOLLOW_ZOOM.max, Math.max(FOLLOW_ZOOM.min, frameW / FOLLOW_SPAN)), tall / PAGE.h);
  return { zoom, w: Math.min(PAGE.w, frameW / zoom), h: Math.min(PAGE.h, tall / zoom), follows: true };
}

export const sameLens = (a: Lens, b: Lens) => a.zoom === b.zoom && a.w === b.w && a.h === b.h && a.follows === b.follows;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The picture's top-left corner when it is centred on `centre`, kept
 *  inside the window. */
export function cornerFor(lens: Lens, centre: Point): Point {
  return { x: clamp(centre.x - lens.w / 2, 0, PAGE.w - lens.w), y: clamp(centre.y - lens.h / 2, 0, PAGE.h - lens.h) };
}

/** Where the recording starts and ends: the page's own top-left corner past
 *  the sidebar's rail, on the greeting and the first of the graph. */
export const HOME: Point = { x: 64, y: 0 };

export const homeFor = (lens: Lens): Point => ({ x: clamp(HOME.x, 0, PAGE.w - lens.w), y: clamp(HOME.y, 0, PAGE.h - lens.h) });

/** The calm box: the pointer may be this far from the picture's centre, as
 *  a share of the picture, before the camera moves. */
export const CALM = { x: 0.2, y: 0.18 } as const;

/** Where the camera should stand (its top-left corner) for a subject at
 *  `subject`, given where it stands now: unmoved while the subject is in
 *  the calm box, else moved just far enough to bring it back to the box's
 *  edge. */
export function settleOn(lens: Lens, corner: Point, subject: Point): Point {
  const cx = corner.x + lens.w / 2;
  const cy = corner.y + lens.h / 2;
  const rx = lens.w * CALM.x;
  const ry = lens.h * CALM.y;
  const nx = cx + Math.max(0, subject.x - cx - rx) + Math.min(0, subject.x - cx + rx);
  const ny = cy + Math.max(0, subject.y - cy - ry) + Math.min(0, subject.y - cy + ry);
  return cornerFor(lens, { x: nx, y: ny });
}

/** The spring's pace (rad/s): a second after it sets off (the length of
 *  the pointer's own glides) the camera has 2% of the way to a new framing
 *  left, and it is at rest there within the pointer's hold. */
export const PACE = 5.2;

export interface Camera {
  /** Its top-left corner now, how fast that is moving, and where it is
   *  going. */
  at: Point;
  speed: Point;
  goal: Point;
}

export const cameraAt = (at: Point): Camera => ({ at: { ...at }, speed: { x: 0, y: 0 }, goal: { ...at } });

/** One axis of a critically damped spring, stepped exactly (so a long frame
 *  cannot overshoot). */
function ease(from: number, speed: number, to: number, dt: number): [number, number] {
  const d = from - to;
  const k = (speed + PACE * d) * dt;
  const e = Math.exp(-PACE * dt);
  return [to + (d + k) * e, (speed - PACE * k) * e];
}

/**
 * What the camera frames:
 *
 *   home     the recording's first picture (the pointer is at rest);
 *   pointer  the pointer, kept in the calm box;
 *   pane     a pane as wide as the picture (the tutor's conversation, which
 *            the recording lays out that wide for a following frame): its
 *            middle is held in the picture's middle, so its lines show
 *            whole, and the pointer is followed down it.
 */
export type Shot = { kind: 'home' } | { kind: 'pointer'; at: Point } | { kind: 'pane'; middle: number; at: Point };

/** Moves the camera over `dt` seconds, in place, toward what this shot
 *  frames. */
export function follow(camera: Camera, lens: Lens, shot: Shot, dt: number): void {
  if (shot.kind === 'home') camera.goal = homeFor(lens);
  else {
    const goal = settleOn(lens, camera.goal, shot.at);
    camera.goal = shot.kind === 'pane' ? { x: cornerFor(lens, { x: shot.middle, y: 0 }).x, y: goal.y } : goal;
  }
  [camera.at.x, camera.speed.x] = ease(camera.at.x, camera.speed.x, camera.goal.x, dt);
  [camera.at.y, camera.speed.y] = ease(camera.at.y, camera.speed.y, camera.goal.y, dt);
}

/** The camera kept inside the window for a new lens (the frame was
 *  resized), where it was. */
export function reframe(camera: Camera, lens: Lens): void {
  const inside = (p: Point): Point => ({ x: clamp(p.x, 0, PAGE.w - lens.w), y: clamp(p.y, 0, PAGE.h - lens.h) });
  camera.at = inside(camera.at);
  camera.goal = inside(camera.goal);
}

/** The window's `translate` for a camera at `at`, in CSS px. */
export const shiftFor = (lens: Lens, at: Point) => `${(-at.x * lens.zoom).toFixed(2)}px ${(-at.y * lens.zoom).toFixed(2)}px`;
