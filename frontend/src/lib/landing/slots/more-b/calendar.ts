/**
 * The tools tour's calendar (slot `more`, variant b): the sample semester's
 * dates as the calendar API returns them (lib/api's Assignment, each read off
 * a syllabus), for the app's own calendar screen (calendar/v2/CalendarV2).
 * Nothing here is fetched or written.
 *
 * "Today" is the stage's Saturday (lib/landing/guide GUIDE_READ_ON: Grow's
 * day, the day the study guide is read), so MA 242's Exam 2 is on the
 * Tuesday after, three days away, as everywhere else on the page. The three
 * courses are the sample semester's (lib/landing/sampleCourse), so each date
 * wears the colour the graph draws its course in.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';
import { GUIDE_READ_ON } from '@/lib/landing/guide';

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
  enrolled_at: '2026-09-01',
  term: 'Fall 2026',
});

export const TOUR_COURSES: EnrolledCourse[] = [
  course('sample-cs112', 'CS 112', 'Data Structures'),
  course('sample-ma242', 'MA 242', 'Linear Algebra'),
  course('sample-stat101', 'STAT 101', 'Statistics'),
];

const date = (id: string, course_id: string, title: string, due_date: string, assignment_type?: string): Assignment => ({
  id,
  user_id: 'sample-student',
  title,
  due_date,
  course_id,
  ...(assignment_type ? { assignment_type } : {}),
});

/** MA 242's second exam: the Tuesday after the stage's Saturday. */
export const TOUR_EXAM_2_ISO = '2026-10-20';

export const TOUR_ASSIGNMENTS: Assignment[] = [
  date('ps6', 'sample-ma242', 'Problem set 6', '2026-10-14'),
  date('lab4', 'sample-cs112', 'Lab 4: linked lists', '2026-10-16'),
  date('read7', 'sample-stat101', 'Reading: chapter 7', '2026-10-18'),
  date('exam2', 'sample-ma242', 'Exam 2', TOUR_EXAM_2_ISO, 'exam'),
  date('ps7-cs', 'sample-cs112', 'Problem set 7: hashing', '2026-10-21'),
  date('quiz4', 'sample-stat101', 'Quiz 4', '2026-10-23', 'quiz'),
  date('ps8', 'sample-ma242', 'Problem set 8', '2026-10-28'),
  date('lab5', 'sample-cs112', 'Lab 5: hash maps', '2026-10-30'),
  date('mid', 'sample-stat101', 'Midterm', '2026-11-05', 'exam'),
  date('mid-cs', 'sample-cs112', 'Midterm', '2026-11-09', 'exam'),
];

/** The calendar's "now": the stage's Saturday. */
export const TOUR_TODAY = GUIDE_READ_ON;
