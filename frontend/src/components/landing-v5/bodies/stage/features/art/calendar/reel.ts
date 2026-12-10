/**
 * The Calendar card's recording (./CalendarRecording) as shots in time
 * (../recording/reel): what a student does with MA 242's syllabus.
 *
 *   1. The calendar is empty; Import a syllabus is pressed.
 *   2. ma242_syllabus.pdf is read: processing, then done, with what it found.
 *   3. Month is picked and October fills, date by date: the problem sets,
 *      the quizzes and Exam 2 on the 20th.
 *   4. Agenda is picked; the page goes down to Exam 2 in Next week, with how
 *      ready its concepts are, and opens it: its course, where its date came
 *      from, its notes and the concepts it covers, weakest first.
 *
 * Pure, so the timing is tested without a page.
 */
import type { Assignment } from '@/lib/api';
import { EXAM_2_ID, SYLLABUS_DATES } from '@/lib/landing/features/calendar';
import { reelOf, type Act, type Shot } from '../recording/reel';

/** Exam 2's row in the Agenda (CalendarViews `calendar-item-<id>`). */
export const EXAM_ROW = `[data-testid="calendar-item-${EXAM_2_ID}"]`;

const OCTOBER = '2026-10';

/** The syllabus's dates in the batches they land in, as ids: everything
 *  before October at once, then October's one by one in date order, then
 *  everything after. */
export function landingBatches(dates: readonly Assignment[]): string[][] {
  const month = (a: Assignment) => (a.due_date ?? '').slice(0, 7);
  const before = dates.filter((a) => month(a) < OCTOBER).map((a) => a.id);
  const october = dates.filter((a) => month(a) === OCTOBER).map((a) => [a.id]);
  const after = dates.filter((a) => month(a) > OCTOBER).map((a) => a.id);
  return [before, ...october, after].filter((b) => b.length > 0);
}

/** The recording's own steps (its `onAct`). */
export const OPEN_EXAM = 'open-exam';
export const READ_SYLLABUS = 'read-syllabus';
export const CLOSE_UPLOAD = 'close-upload';
/** `land:<n>`: the n-th batch of the syllabus's dates arrives. */
export const LAND = 'land:';

/** The batches the dates land in: the weeks before October at
 *  once, then October's dates one by one, then the rest. */
export const BATCHES = landingBatches(SYLLABUS_DATES);

/** The month's grid (CalendarViews `calendar-month`). */
export const MONTH_GRID = '[data-testid="calendar-month"]';

/** Seconds between two of October's dates landing. */
const LAND_EVERY = 0.17;

/** The first batch lands as Month comes up; the rest land one by one while
 *  the page settles on the grid (on a phone the grid needs the room). */
const landing: Act[] = BATCHES.slice(1).map((_, i) => ({ at: 0.1 + i * LAND_EVERY, call: `${LAND}${i + 1}` }));

/** About 12.5 seconds, both fades in. */
export const SHOTS: readonly Shot[] = [
  { to: null, move: 0, hold: 1.3, acts: [{ at: 0.75, click: 'calendar-empty-import' }] },
  { to: null, move: 0, hold: 2.1, acts: [{ at: 1.0, call: READ_SYLLABUS }] },
  {
    to: null,
    move: 0,
    hold: 0.8,
    acts: [
      { at: 0, call: CLOSE_UPLOAD },
      { at: 0.3, click: 'calendar-view-month' },
      { at: 0.55, call: `${LAND}0` },
    ],
  },
  { to: MONTH_GRID, move: 0.5, hold: 2.3, acts: landing },
  { to: null, move: 0, hold: 0.5, acts: [{ at: 0.05, click: 'calendar-view-agenda' }] },
  { to: EXAM_ROW, move: 0.8, hold: 3.4, acts: [{ at: 0.35, call: OPEN_EXAM }] },
];

export const CALENDAR_REEL = reelOf(SHOTS);
