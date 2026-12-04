/**
 * The desk's windows (screens variant b): which page each one is, its
 * label, where it lies on the finished desk, and how it sits in the neat
 * stack the desk is dealt from.
 *
 * The desk is drawn on a 1120 x 620 design (a 1440 x 900 window's measure
 * under the heading); every rectangle is a fraction of the desk box, so the
 * composition holds from 1024 px wide and 460 px tall up. A window's content
 * is never scaled: the window's edge crops it, as a crop of the page would.
 *
 *   ┌Study─────────┐                              ┌Library─┐
 *   │        ┌Calendar (front)──────────────────┐ │        │
 *   │        │ Next week · Exam 2 in 3 days     │ │        │
 *   └────────│                                  │ └────────┘
 *   ┌Flashcards──┐                      ┌Grades──────────────┐
 *   │            │  ┌Study guides───────┐│ Linear Algebra   B │
 *   │            │  │ Exam 2 · Quiz 4   ││                    │
 *   └────────────┘  └───────────────────┘└────────────────────┘
 *
 * Like papers laid down one after another, a sheet lower on the desk lies
 * on the ones above it: the top row is under the calendar, the bottom row
 * over its foot. So every sheet's label (its top strip) is in view, and what
 * an overlap hides is a page's far side or foot, never what it is there to
 * show: the calendar starts right of Study's "Ready for Exam 2" and ends
 * above Grades, at every desk width from 1024 px. The two back sheets keep the slight turn they were put down with;
 * the four in front lie square, so their text stays crisp.
 */

export type WindowId = 'study' | 'calendar' | 'library' | 'cards' | 'guide' | 'grades';

export interface DeskWindow {
  id: WindowId;
  /** The page's name, as the app's navigation (or the page's own title)
   *  calls it. */
  label: string;
  /** The page's icon (components/Icon, or the Study hub's cards glyph). */
  icon: string;
  /** Where it lies on the finished desk: fractions of the desk box. */
  rect: { x: number; y: number; w: number; h: number };
  /** Its turn at rest, in degrees (the front window lies square). */
  rest: number;
  /** Its place in the pile, bottom (1) to top. */
  z: number;
  /** In the stack: a few pixels off the pile's centre, and a slight turn. */
  stack: { dx: number; dy: number; rot: number };
  /** When it leaves the stack, as a fraction of the assembly: the top
   *  sheet first, as a pile is dealt, each close behind the one before. */
  delay: number;
}

const W = 1120;
const H = 620;
const rect = (x: number, y: number, w: number, h: number) => ({ x: x / W, y: y / H, w: w / W, h: h / H });

/** In reading order (the tab order and what a screen reader lists): the top
 *  row left to right, then the bottom row. `z` stacks them. */
export const WINDOWS: readonly DeskWindow[] = [
  { id: 'study', label: 'Study', icon: 'study', rect: rect(0, 0, 432, 300), rest: -0.7, z: 1, stack: { dx: -12, dy: -6, rot: -2.2 }, delay: 0.12 },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', rect: rect(352, 40, 528, 300), rest: 0, z: 4, stack: { dx: 0, dy: 0, rot: 0 }, delay: 0.05 },
  { id: 'library', label: 'Library', icon: 'library', rect: rect(864, 0, 256, 300), rest: 0.9, z: 2, stack: { dx: 10, dy: -10, rot: 2.4 }, delay: 0.1 },
  { id: 'cards', label: 'Flashcards', icon: 'cards', rect: rect(16, 326, 404, 294), rest: 0, z: 3, stack: { dx: -8, dy: 12, rot: 1.6 }, delay: 0.075 },
  { id: 'guide', label: 'Study guides', icon: 'file', rect: rect(436, 384, 296, 236), rest: 0, z: 5, stack: { dx: 6, dy: 14, rot: -1.2 }, delay: 0.025 },
  { id: 'grades', label: 'Grades', icon: 'star', rect: rect(744, 330, 376, 290), rest: 0, z: 6, stack: { dx: 12, dy: 8, rot: -1.8 }, delay: 0 },
];

/** The one window in front: the largest, square, in the middle. */
export const FRONT: WindowId = 'calendar';

/** The latest delay: each window's own move spans the rest. */
export const MAX_DELAY = Math.max(...WINDOWS.map((w) => w.delay));

/** On a phone the windows are a pile dealt down the page, front first. */
export const PILE_ORDER: readonly WindowId[] = ['calendar', 'study', 'cards', 'guide', 'grades', 'library'];

export const windowById = (id: WindowId): DeskWindow => {
  const w = WINDOWS.find((x) => x.id === id);
  if (!w) throw new Error(`No desk window ${id}`);
  return w;
};
