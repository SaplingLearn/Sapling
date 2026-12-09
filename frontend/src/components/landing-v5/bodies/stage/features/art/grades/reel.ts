/**
 * The Grades recording's script (./GradesRecording): what a student does on
 * MA 242's gradebook, as shots in time (../recording/reel).
 *
 *   top        the course's grade (B+), its Gradescope controls and the
 *              syllabus's categories on the composition bar. The pointer
 *              presses Sync Gradescope; the sync lands, the grade counts up
 *              to an A−, the Midterms slot fills, the status line says what
 *              an A needs. The pointer presses the Midterms label.
 *   midterms   Graded work, at the Midterms group the press lit: Exam 1, the
 *              score the sync brought in, opens into the list.
 *   predict    the composition bar over "Predict your grade": the pointer
 *              drags the final exam's slider to 95, and the bar turns to a
 *              dashed, predicted A.
 *   back up    the masthead: Now A−, Predicted A.
 *
 * Pure, so the timing is tested without a page.
 */
import { reelOf, type Shot } from '../recording/reel';
import { GRADES_CATEGORY } from '@/lib/landing/features/grades';

/** The recording's own steps (its `onAct`). */
export const ACT = {
  /** The pointer goes to Sync Gradescope. */
  aimSync: 'aim-sync',
  /** It presses it: the app's sync starts ("Syncing…"). */
  sync: 'sync',
  /** Gradescope answers: one new score. */
  land: 'land',
  /** The pointer goes to the Midterms label under the bar. */
  aimMidterms: 'aim-midterms',
  /** It presses it: the screen lights the Midterms group. */
  openMidterms: 'open-midterms',
  /** The new row opens into Graded work. */
  arrive: 'arrive',
  /** The group's light goes out, as the screen's does. */
  calm: 'calm',
  /** The pointer goes to the final exam's slider. */
  aimFinal: 'aim-final',
  /** It takes hold of the slider and drags it to the score tried. */
  drag: 'drag',
  /** It lets go and moves off. */
  release: 'release',
} as const;

const call = (at: number, name: string) => ({ at, call: name });

/** Graded work's Midterms group (AssignmentList's own anchor). */
export const MIDTERMS_GROUP = `#category-${GRADES_CATEGORY.midterms}`;
/** The composition section (it holds the target grade picker). */
export const COMPOSITION = 'section:has([data-testid="gradebook-target-grade"])';

/** How long the final's slider takes to reach the score tried, seconds. */
export const DRAG_SECONDS = 1.2;

export const SHOTS: readonly Shot[] = [
  {
    to: null,
    move: 0,
    hold: 4.3,
    acts: [call(0.4, ACT.aimSync), call(1.1, ACT.sync), call(2.1, ACT.land), call(3.3, ACT.aimMidterms), call(4.0, ACT.openMidterms)],
  },
  { to: MIDTERMS_GROUP, move: 0.9, hold: 2.0, acts: [call(0.15, ACT.arrive), call(1.7, ACT.calm)] },
  {
    to: COMPOSITION,
    move: 1.0,
    hold: 3.3,
    acts: [call(0.3, ACT.aimFinal), call(0.95, ACT.drag), call(0.95 + DRAG_SECONDS + 0.25, ACT.release)],
  },
  { to: 'h1', move: 0.9, hold: 1.7 },
];

export const GRADES_REEL = reelOf(SHOTS);
