/**
 * The tool index's sample semester (components/landing-v5/bodies/stage/
 * slots/more/A): the stage's three courses as the app's course list returns
 * them, and the day every pane is read on. Nothing here is fetched.
 *
 * The day is the stage's Saturday (lib/landing/bodies/stage/guide): the quiz
 * has been taken, the study guide written after it, and MA 242's Exam 2 is
 * on the Tuesday after, three days out, as the guide's chip and Grow's say.
 * So the calendar, the grade predictor and the library all stand on the
 * same week the loop above them told.
 */
import type { EnrolledCourse } from '@/lib/api';
import { paletteFor } from '@/lib/data';
import { STAGE_GUIDE, STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';
import { THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';

/** The panes' "today": the stage's Saturday, as a day. */
export const TODAY = new Date(STAGE_GUIDE_READ_ON.getFullYear(), STAGE_GUIDE_READ_ON.getMonth(), STAGE_GUIDE_READ_ON.getDate());

/** MA 242's Exam 2, the day the stage's guide counts down to. */
export const EXAM_2_ISO = STAGE_GUIDE.due_date ?? '2026-10-20';

export const TERM = 'Fall 2026';

const course = (course_id: string, course_code: string, course_name: string): EnrolledCourse => ({
  enrollment_id: `${course_id}-enrollment`,
  course_id,
  course_code,
  course_name,
  school: '',
  department: '',
  // The colour the graph draws the course in (lib/data paletteFor).
  color: paletteFor(course_id),
  nickname: null,
  node_count: 0,
  enrolled_at: '2026-09-02',
  term: TERM,
});

export const MA242 = course(THREAD_COURSE_ID, THREAD_COURSE_CODE, 'Linear Algebra');

export const COURSES: readonly EnrolledCourse[] = [
  course('sample-cs112', 'CS 112', 'Data Structures'),
  MA242,
  course('sample-stat101', 'STAT 101', 'Statistics'),
];
