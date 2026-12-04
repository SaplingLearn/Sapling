/**
 * The desk's windows (screens variant b): which page each one is, its
 * label, where it lies on the finished desk, and how it sits in the neat
 * stack the desk is dealt from.
 *
 * The desk is 1120 x 800 px, drawn only where a window is wide enough to
 * hold it at that size (1280 px and up; below, the pile). Every rectangle is
 * in pixels and every page inside is at its own size, so what a sheet shows
 * is the same at every desk width: nothing is scaled, nothing reflows.
 *
 *    ┌Study──────────┐                 ┌Library──────────────┐
 *    │ 50% Ready  ┌Calendar (front)──────────────┐ Lecture 15 │
 *    │            │ Next week                    │ slides     │
 *    ┌Flashcards──┐ Exam 2 · PS 7 · Quiz 4       │            │
 *    │ Card 3 of 8│└──────────────────────────────┘           │
 *    │ What makes │┌Study guides──┐┌Grades───────────────────┐
 *    │ λ …        ││ Exam 2 guide ││ 84.6% B, the bar, legend│
 *    └────────────┘└──────────────┘└─────────────────────────┘
 *
 * Like papers laid down one after another, a sheet lower on the desk lies
 * on the ones above it. The two back sheets are tucked deep under the
 * calendar: Study's blank right side; the Library's first file, its strip
 * still showing above the calendar's top edge and its second file beside
 * it. Each sheet is as tall as its page's natural stop (its last row, card
 * or legend) or runs on under a lower sheet, so no edge and no covering
 * sheet lands on a line of text, and every label strip is in view (a test
 * holds both). The two back sheets keep a visible turn; the four in front
 * lie square, so their text stays crisp.
 */

/** The desk's size, in pixels. */
export const DESK_W = 1120;
export const DESK_H = 800;

export type WindowId = 'study' | 'calendar' | 'library' | 'cards' | 'guide' | 'grades';

export interface DeskWindow {
  id: WindowId;
  /** The page's name, as the app's navigation (or the page's own title)
   *  calls it. */
  label: string;
  /** The page's icon (components/Icon, or the Study hub's cards glyph). */
  icon: string;
  /** Where it lies on the finished desk, in pixels. */
  rect: { x: number; y: number; w: number; h: number };
  /** Its turn at rest, in degrees (look.ts ROT; the front window lies
   *  square). */
  rest: number;
  /** Its place in the pile, bottom (1) to top. */
  z: number;
  /** In the stack: a few pixels off the pile's centre, and a slight turn. */
  stack: { dx: number; dy: number; rot: number };
  /** When it leaves the stack, in ms: the top sheet first, as a pile is
   *  dealt, each 100 ms behind the one above it. */
  delay: number;
}

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/** In reading order (the tab order and what a screen reader lists): the top
 *  row left to right, then the bottom row. `z` stacks them. */
export const WINDOWS: readonly DeskWindow[] = [
  { id: 'study', label: 'Study', icon: 'study', rect: rect(0, 24, 420, 330), rest: -1.8, z: 1, stack: { dx: -12, dy: -6, rot: -3 }, delay: 500 },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', rect: rect(300, 36, 590, 470), rest: 0, z: 3, stack: { dx: 0, dy: 0, rot: 0 }, delay: 300 },
  { id: 'library', label: 'Library', icon: 'library', rect: rect(660, 0, 460, 340), rest: 1.6, z: 2, stack: { dx: 10, dy: -10, rot: 2.6 }, delay: 400 },
  { id: 'cards', label: 'Flashcards', icon: 'cards', rect: rect(0, 276, 300, 451), rest: 0, z: 4, stack: { dx: -8, dy: 12, rot: 1.6 }, delay: 200 },
  { id: 'guide', label: 'Study guides', icon: 'file', rect: rect(324, 391, 364, 383), rest: 0, z: 5, stack: { dx: 6, dy: 14, rot: -1.2 }, delay: 100 },
  { id: 'grades', label: 'Grades', icon: 'star', rect: rect(672, 350, 448, 409), rest: 0, z: 6, stack: { dx: 12, dy: 8, rot: -1.8 }, delay: 0 },
];

/** The one window in front: the largest, square, in the middle. */
export const FRONT: WindowId = 'calendar';

/** The latest delay: each window's own move spans the rest. */
export const MAX_DELAY = Math.max(...WINDOWS.map((w) => w.delay));

/** Under 1280 px the windows are a pile dealt down the page, shortest
 *  first: each card sticks 44 px (one strip) lower than the one before and
 *  is never more than 44 px shorter than it (look.ts PILE_BODY, at every
 *  width), so it covers all of the card under it but its strip. */
export const PILE_ORDER: readonly WindowId[] = ['study', 'library', 'grades', 'guide', 'calendar', 'cards'];

export const windowById = (id: WindowId): DeskWindow => {
  const w = WINDOWS.find((x) => x.id === id);
  if (!w) throw new Error(`No desk window ${id}`);
  return w;
};
