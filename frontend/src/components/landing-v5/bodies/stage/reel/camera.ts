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

/**
 * The app's frame round its page (ShellFrame): the page is a rounded panel
 * inside the sidebar's green, which shows for this many px above it, to
 * its right and under it. A picture that took in a strip of that and none
 * of the sidebar drew a green line along the frame's own edge, there and
 * gone as the camera moved (along the top over the greeting, down the right
 * side over today's plan). So the camera keeps inside the panel on those
 * three sides. The fourth is the sidebar itself, which the recording does
 * show, opening.
 */
export const SHELL = 8;

/** The panel's height: the most a following picture shows. */
const PANEL_H = PAGE.h - 2 * SHELL;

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
  // at the phone's scale, which left a bare band under it. It is the
  // page's panel that fills it, not the window: the window's height took in
  // the shell's green above the panel and under it (SHELL).
  const zoom = Math.max(Math.min(FOLLOW_ZOOM.max, Math.max(FOLLOW_ZOOM.min, frameW / FOLLOW_SPAN)), tall / PANEL_H);
  return { zoom, w: Math.min(PAGE.w, frameW / zoom), h: Math.min(PANEL_H, tall / zoom), follows: true };
}

/** Whether a picture takes in the page from its top to its foot. One that
 *  does not can show what stands on the page's foot (the graph's key, its
 *  search and zoom) only cut by its own edge. */
export const showsFoot = (lens: Lens) => lens.h >= PANEL_H - 0.5;

export const sameLens = (a: Lens, b: Lens) => a.zoom === b.zoom && a.w === b.w && a.h === b.h && a.follows === b.follows;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where the camera's corner may stand: the whole window's width from its
 *  left edge to the panel's right, and the panel's height. A picture as
 *  tall as the window (a very wide portrait frame) has no choice, and is
 *  centred. */
export function rangeFor(lens: Lens): { x: [number, number]; y: [number, number] } {
  const top = Math.min(SHELL, Math.max(0, PAGE.h - lens.h) / 2);
  return { x: [0, Math.max(0, PAGE.w - SHELL - lens.w)], y: [top, Math.max(top, PAGE.h - lens.h - top)] };
}

/** A corner kept where the camera may stand. */
function inside(lens: Lens, p: Point): Point {
  const { x, y } = rangeFor(lens);
  return { x: clamp(p.x, x[0], x[1]), y: clamp(p.y, y[0], y[1]) };
}

/** The picture's top-left corner when it is centred on `centre`, kept
 *  inside the window. */
export function cornerFor(lens: Lens, centre: Point): Point {
  return inside(lens, { x: centre.x - lens.w / 2, y: centre.y - lens.h / 2 });
}

/** Where the recording starts and ends: the page's own top-left corner past
 *  the sidebar's rail, on the greeting and the first of the graph. */
export const HOME: Point = { x: 64, y: SHELL };

export const homeFor = (lens: Lens): Point => inside(lens, HOME);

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
 *
 * `head`, on a page that has one, is how deep it is (underHead).
 */
/** A page's head, in the window's px: how far down it reaches, and how far
 *  right. */
export interface Head {
  foot: number;
  right: number;
}

export type Shot =
  | { kind: 'home' }
  | { kind: 'pointer'; at: Point; head?: Head }
  /** `rows`: the top and the foot of what the pane's rows stand in, the
   *  largest first (the column of cards, then the pane's own card): the
   *  picture shows whole the first that fits in it. */
  | { kind: 'pane'; middle: number; at: Point; head?: Head; rows?: Rows[] };

/** A run of rows on the page: its top and its foot. */
export type Rows = [top: number, foot: number];

/** The most room a picture leaves above a column it shows whole. */
const ROOM = 12;

/**
 * Where the picture starts to show a column whole (today's cards, beside
 * the graph), or null when the column is taller than the picture. It starts
 * a little above the column's first row, with the room to spare shared
 * above and under it up to ROOM: so neither edge cuts a row. Framed on the
 * pointer alone, the picture's foot ran through the cards (a mastery bar
 * drawn along the frame's own foot, a legend cut through its words), and a
 * short picture's top ran through the card above the pointer's.
 */
export function columnTop(lens: Lens, [top, foot]: Rows): number | null {
  const spare = lens.h - (foot - top);
  return spare < 0 ? null : inside(lens, { x: 0, y: top - Math.min(ROOM, spare / 2) }).y;
}

/** Under a hidden head, the subject keeps this share of the picture's
 *  height between it and the picture's top edge. */
const HEADROOM = 0.15;

/** A page's head (the dashboard's greeting and its quote, `head` px deep)
 *  shows whole or not at all: a picture whose top edge would cut through it
 *  starts just under it instead. Cut, the quote's last line stood against
 *  the frame's top edge like a caption, for as long as the concept's card
 *  was open. Where that would leave the subject (at `subject`, the
 *  pointer's height on the page) against the picture's top edge, the head
 *  shows whole instead: a short picture (a phone held sideways) otherwise
 *  cut the button the pointer was pressing. A head that is out of the
 *  picture, to its left, is not this rule's concern (`follow`). */
export function underHead(lens: Lens, y: number, head: number, subject: number): number {
  const [top, foot] = rangeFor(lens).y;
  if (!(y > top && y < head)) return y;
  const under = Math.min(head, foot);
  return subject - under >= lens.h * HEADROOM ? under : top;
}

/** Moves the camera over `dt` seconds, in place, toward what this shot
 *  frames. */
export function follow(camera: Camera, lens: Lens, shot: Shot, dt: number): void {
  if (shot.kind === 'home') camera.goal = homeFor(lens);
  else {
    const goal = { ...settleOn(lens, camera.goal, shot.at) };
    if (shot.kind === 'pane') {
      goal.x = cornerFor(lens, { x: shot.middle, y: 0 }).x;
      goal.y = shot.rows?.map((rows) => columnTop(lens, rows)).find((top) => top !== null) ?? goal.y;
    }
    if (shot.head && goal.x < shot.head.right) goal.y = underHead(lens, goal.y, shot.head.foot, shot.at.y);
    camera.goal = goal;
  }
  const range = rangeFor(lens);
  [camera.at.x, camera.speed.x] = held(ease(camera.at.x, camera.speed.x, camera.goal.x, dt), range.x);
  [camera.at.y, camera.speed.y] = held(ease(camera.at.y, camera.speed.y, camera.goal.y, dt), range.y);
}

/** One axis kept where the camera may stand, stopped at the edge it met.
 *  The spring does not overshoot a goal it has been easing toward, but a
 *  goal that jumps nearer while it is moving fast (a new beat, a frame
 *  resized under way) can carry it past: at the window's edge that showed
 *  the bare frame beside the window. */
function held([at, speed]: [number, number], [min, max]: [number, number]): [number, number] {
  if (at < min) return [min, Math.max(0, speed)];
  if (at > max) return [max, Math.min(0, speed)];
  return [at, speed];
}

/** The camera kept where it may stand for a new lens (the frame was
 *  resized), where it was. */
export function reframe(camera: Camera, lens: Lens): void {
  camera.at = inside(lens, camera.at);
  camera.goal = inside(lens, camera.goal);
}

/** The window's `translate` for a camera at `at`, in CSS px. */
export const shiftFor = (lens: Lens, at: Point) => `${(-at.x * lens.zoom).toFixed(2)}px ${(-at.y * lens.zoom).toFixed(2)}px`;
