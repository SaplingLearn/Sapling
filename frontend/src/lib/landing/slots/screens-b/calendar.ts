/**
 * The desk's calendar (screens variant b): the sample semester's dates, as
 * the calendar API returns them (lib/api's Assignment, each read off a
 * syllabus), for the app's own calendar page (calendar/v2/CalendarV2).
 * Nothing here is fetched.
 *
 * The dates are the page's shared ones (the same as lib/landing/slots/
 * more-c/calendar): PS 6 MA 242 Wed 14 Oct, Lab 4 CS 112 Fri 16, Exam 2
 * MA 242 Tue 20, PS 7 CS 112 Wed 21, Quiz 4 STAT 101 Fri 23, PS 8 MA 242
 * Wed 28. "Today" is the stage's Saturday (lib/landing/guide GUIDE_READ_ON,
 * Grow's day), so Exam 2 is three days away, as everywhere else on the page.
 * The three courses are the sample semester's (lib/landing/sampleCourse),
 * so each date wears the colour the graph draws its course in.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';
import { GUIDE_READ_ON } from '@/lib/landing/guide';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';

const course = (course_id: string, course_code: string, course_name: string): EnrolledCourse => ({
  enrollment_id: `${course_id}-enrollment`,
  course_id,
  course_code,
  course_name,
  school: '',
  department: '',
  color: null,
  nickname: null,
  node_count: 0,
  enrolled_at: '2026-08-31',
  term: 'Fall 2026',
});

/** The sample semester's three courses, MA 242 (the thread's) among them. */
export const DESK_COURSES: EnrolledCourse[] = [
  course('sample-cs112', 'CS 112', 'Data Structures'),
  course(THREAD_COURSE_ID, 'MA 242', 'Linear Algebra'),
  course('sample-stat101', 'STAT 101', 'Statistics'),
];

const date = (id: string, course_id: string, title: string, due_date: string, assignment_type?: string): Assignment & { source: string } => ({
  id,
  user_id: 'sample-student',
  title,
  due_date,
  course_id,
  source: 'syllabus',
  ...(assignment_type ? { assignment_type } : {}),
});

/** Exam 2's day: the Tuesday after the stage's Saturday. */
export const DESK_EXAM_ISO = '2026-10-20';

export const DESK_ASSIGNMENTS: Assignment[] = [
  date('ps6', THREAD_COURSE_ID, 'PS 6', '2026-10-14'),
  date('lab4', 'sample-cs112', 'Lab 4', '2026-10-16'),
  date('exam2', THREAD_COURSE_ID, 'Exam 2', DESK_EXAM_ISO, 'exam'),
  date('ps7', 'sample-cs112', 'PS 7', '2026-10-21'),
  date('quiz4', 'sample-stat101', 'Quiz 4', '2026-10-23', 'quiz'),
  date('ps8', THREAD_COURSE_ID, 'PS 8', '2026-10-28'),
];

/** The calendar's "now": the stage's Saturday, Grow's day. */
export const DESK_NOW = GUIDE_READ_ON;
