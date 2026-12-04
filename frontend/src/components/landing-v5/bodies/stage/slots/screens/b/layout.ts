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
 *   ┌flashcards──────┐                   ┌readiness───┐
 *   │  What is an ┌calendar (front)──────┐  │
 *   │  eigenvalue?│  Mon  Tue  Wed  Thu  │──┘
 *   └─────────────│        Exam 2        │
 *   ┌guide──────┐ │                      │
 *   │  space bar│ └──────────┌grades─────┴────────────┐
 *   │         ┌library──┐    │  now 85.1% B           │
 *   └─────────│         │────│                        │
 *             └─────────┘    └────────────────────────┘
 *
 * Every overlap falls on a window's margin or its least telling side (the
 * flashcard's empty right half, the library's columns after the name, the
 * grade projector's top air), never on the detail it is there to show.
 */

export type WindowId = 'calendar' | 'guide' | 'readiness' | 'flashcards' | 'grades' | 'library';

export interface DeskWindow {
  id: WindowId;
  /** The window's one label, in the app's own words (2 to 4 words). */
  label: string;
  /** Where it lies on the finished desk: fractions of the desk box. */
  rect: { x: number; y: number; w: number; h: number };
  /** Its place in the pile, bottom (0) to top; the front window is on top. */
  z: number;
  /** In the stack: a few pixels off the pile's centre, and a slight turn. */
  stack: { dx: number; dy: number; rot: number };
  /** When it leaves the stack, as a fraction of the assembly (shrinking
   *  gaps: the first ones go a beat apart, the last ones close behind). */
  delay: number;
}

const W = 1120;
const H = 620;
const rect = (x: number, y: number, w: number, h: number) => ({ x: x / W, y: y / H, w: w / W, h: h / H });

/** In reading order (the tab order and what a screen reader lists): the top
 *  row left to right, then the bottom row. `z` stacks them. */
export const WINDOWS: readonly DeskWindow[] = [
  { id: 'flashcards', label: 'Flashcard review', rect: rect(0, 0, 420, 262), z: 2, stack: { dx: 14, dy: -8, rot: 2.1 }, delay: 0.075 },
  { id: 'calendar', label: 'Calendar, from your syllabus', rect: rect(310, 60, 520, 300), z: 6, stack: { dx: 0, dy: 0, rot: 0 }, delay: 0.15 },
  { id: 'readiness', label: 'Exam readiness', rect: rect(800, 12, 320, 198), z: 3, stack: { dx: -10, dy: 12, rot: -2.4 }, delay: 0.13 },
  { id: 'guide', label: 'Exam 2 study guide', rect: rect(0, 258, 346, 362), z: 5, stack: { dx: -12, dy: -6, rot: 1.1 }, delay: 0 },
  { id: 'library', label: 'Library with summaries', rect: rect(330, 404, 300, 216), z: 1, stack: { dx: -6, dy: 16, rot: 1.4 }, delay: 0.105 },
  { id: 'grades', label: 'Grade projection', rect: rect(560, 332, 560, 252), z: 4, stack: { dx: 10, dy: 10, rot: -1.6 }, delay: 0.04 },
];

/** The one window in front: on top of the pile, and labelled when nothing
 *  else is lifted. */
export const FRONT: WindowId = 'calendar';

/** The latest delay: each window's own move spans the rest. */
export const MAX_DELAY = Math.max(...WINDOWS.map((w) => w.delay));

/** On a phone the windows are a pile dealt down the page, front first. */
export const PILE_ORDER: readonly WindowId[] = ['calendar', 'guide', 'readiness', 'flashcards', 'grades', 'library'];

export const windowById = (id: WindowId): DeskWindow => {
  const w = WINDOWS.find((x) => x.id === id);
  if (!w) throw new Error(`No desk window ${id}`);
  return w;
};
