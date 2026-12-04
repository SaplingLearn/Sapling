/**
 * The day the screens rail (variant c) is read on, and the one exam every
 * tile counts towards: the stage's sample semester (Fall 2026, the three
 * courses of lib/landing/sampleCourse), on Saturday 17 October, the loop's
 * Check and Grow day, after the quiz. MA 242's Exam 2 is on Tuesday 20
 * October, three days out, as everywhere else on the page.
 */
import type { EnrolledCourse } from '@/lib/api';
import { THREAD_COURSE_COLOR, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';

/** Saturday 17 October 2026, mid-morning, local time. */
export const TODAY = new Date(2026, 9, 17, 10, 30, 0);

/** MA 242's Exam 2. */
export const EXAM_DAY_ISO = '2026-10-20';
export const EXAM_2 = { id: 'sample-ma242-exam2', title: 'Exam 2', iso: EXAM_DAY_ISO } as const;

/** A local time on a day of October 2026 (September for `month` 9), as the
 *  API's ISO timestamp. */
export const at = (day: number, hour = 12, minute = 0, month = 10) => new Date(2026, month - 1, day, hour, minute).toISOString();

/** MA 242 as the courses API returns it. */
export const MA242: EnrolledCourse = {
  enrollment_id: `${THREAD_COURSE_ID}-enrollment`,
  course_id: THREAD_COURSE_ID,
  course_code: THREAD_COURSE_CODE,
  course_name: 'Linear Algebra',
  school: '',
  department: '',
  color: THREAD_COURSE_COLOR,
  nickname: null,
  node_count: 0,
  enrolled_at: '2026-09-02',
  term: 'Fall 2026',
};
