/**
 * The calendar crop of the 'more' slot's variant C: the sample semester's
 * dates around MA 242's Exam 2, as the calendar API returns them (lib/api's
 * Assignment, each marked as read off a syllabus), for the app's own month
 * grid (calendar/v2: toItems, monthCells, MonthView). Nothing is fetched.
 *
 * The dates agree with the rest of the page: the kit's study guide
 * (lib/landing/guide) is read on Saturday 17 October 2026 with Exam 2
 * "in 3 days", so the exam is Tuesday 20 October, and the stage's Map step
 * (Monday, "Exam 2 in 8 days") is Monday 12 October: the calendar's today.
 * The three courses are the sample semester's (lib/landing/sampleCourse), so
 * each date carries the colour the graph draws its course in.
 *
 * The crop shows the exam's weeks: the month grid's cells from the Monday of
 * today's week, three weeks of them, under the grid's weekday header.
 */
import { monthCells, toItems, type DayCell } from '@/components/calendar/v2/calendarModel';
import type { Assignment, EnrolledCourse } from '@/lib/api';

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
  enrolled_at: '2026-09-02',
  term: 'Fall 2026',
});

const COURSES: EnrolledCourse[] = [
  course('sample-cs112', 'CS 112', 'Data Structures'),
  course('sample-ma242', 'MA 242', 'Linear Algebra'),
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

/** MA 242's Exam 2 (the guide's due date). */
export const EXAM_DAY_ISO = '2026-10-20';

const ASSIGNMENTS = [
  date('ps6', 'sample-ma242', 'Problem set 6', '2026-10-14'),
  date('lab4', 'sample-cs112', 'Lab 4: linked lists', '2026-10-16'),
  date('exam2', 'sample-ma242', 'Exam 2', EXAM_DAY_ISO, 'exam'),
  date('ps7', 'sample-cs112', 'Problem set 7: hashing', '2026-10-21'),
  date('quiz4', 'sample-stat101', 'Quiz 4', '2026-10-23', 'quiz'),
  date('ps8', 'sample-ma242', 'Problem set 8', '2026-10-28'),
];

/** The calendar's "today": the Monday of the stage's Map step. */
export const CALENDAR_TODAY = new Date(2026, 9, 12);

const ITEMS = toItems(ASSIGNMENTS, COURSES);
const MONTH = monthCells(CALENDAR_TODAY, ITEMS, CALENDAR_TODAY);
const FROM = MONTH.findIndex((c) => c.today);

/** Three weeks of the month grid, from today's Monday. */
export const EXAM_WEEKS: DayCell[] = MONTH.slice(FROM, FROM + 21);
