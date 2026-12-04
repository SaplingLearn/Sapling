/**
 * The desk's calendar (screens variant b): the sample semester's dates around
 * MA 242's Exam 2, as the calendar API returns them (lib/api's Assignment,
 * each read off a syllabus), run through the app's own calendar model
 * (calendar/v2/calendarModel: toItems, monthCells) for its Month view.
 * Nothing here is fetched.
 *
 * "Today" is the stage's Saturday (lib/landing/guide GUIDE_READ_ON, the day
 * its study guide is read): Exam 2 is the Tuesday after. The desk shows the
 * month view's rows from the exam's week on, so the exam is in the first row
 * however short the window; the window's edge crops the rest of October, as
 * a crop of the page would.
 */
import { monthCells, parseDay, startOfWeek, toItems, type DayCell } from '@/components/calendar/v2/calendarModel';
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

const COURSES: EnrolledCourse[] = [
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

const ASSIGNMENTS = [
  date('ps6', THREAD_COURSE_ID, 'Problem set 6', '2026-10-14'),
  date('lab4', 'sample-cs112', 'Lab 4: linked lists', '2026-10-16'),
  date('exam2', THREAD_COURSE_ID, 'Exam 2', '2026-10-20', 'exam'),
  date('ps7', 'sample-cs112', 'Problem set 7', '2026-10-22'),
  date('quiz4', 'sample-stat101', 'Quiz 4', '2026-10-23', 'quiz'),
  date('ps7-ma', THREAD_COURSE_ID, 'Problem set 7', '2026-10-28'),
  date('quiz3', THREAD_COURSE_ID, 'Quiz 3', '2026-10-30', 'quiz'),
];

/** The calendar's "today": the stage's Saturday. */
export const DESK_TODAY = new Date(GUIDE_READ_ON.getFullYear(), GUIDE_READ_ON.getMonth(), GUIDE_READ_ON.getDate());

/** Exam 2's day (the Tuesday after the stage's Saturday). */
export const DESK_EXAM_ISO = '2026-10-20';

/** Three weeks of October's month view from the exam's week (21 cells,
 *  Monday first; November's days are drawn out of month, as the month view
 *  draws its last row). A tall window still crops the grid, never ends it. */
export const DESK_CELLS: DayCell[] = (() => {
  const items = toItems(ASSIGNMENTS, COURSES);
  const first = startOfWeek(parseDay(DESK_EXAM_ISO));
  const month = monthCells(DESK_TODAY, items, DESK_TODAY);
  const start = month.findIndex((c) => c.day.getTime() === first.getTime());
  const cells = month.slice(start, start + 21);
  if (start < 0 || cells.length !== 21) throw new Error('The desk calendar needs three weeks from the exam’s in October’s month view');
  return cells;
})();
