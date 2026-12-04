/**
 * The calendar page of the app tour (stage slot "screens", variant a): the
 * sample semester's dates (Fall 2026, the stage's three courses, lib/landing/
 * slots/more-a/semester, each in the colour the graph draws it in) as the
 * calendar API returns them (lib/api's Assignment, each read off a
 * syllabus), for the app's own calendar page (calendar/v2/CalendarV2).
 * Nothing here is fetched.
 *
 * The dates are the page's (lib/landing/slots/more-c/calendar): PS 6 on
 * Wednesday 14 October, Lab 4 on Friday 16, MA 242's Exam 2 on Tuesday 20,
 * then PS 7, Quiz 4 and PS 8; MA 242's Exam 1 (29 September) and final
 * (15 December) give the Study hub its exam tabs. "Today" is the stage's
 * Saturday, 17 October, so Exam 2 is three days out, as everywhere else on
 * the page; what is already past sits in the Agenda's "Earlier" fold.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';
import { COURSES, EXAM_2_ISO, TODAY } from '@/lib/landing/slots/more-a/semester';

export const TOUR_COURSES: EnrolledCourse[] = [...COURSES];

const CS112 = 'sample-cs112';
const MA242 = 'sample-ma242';
const STAT101 = 'sample-stat101';

const date = (id: string, course_id: string, title: string, due_date: string, assignment_type?: string): Assignment & { source: string } => ({
  id: `tour-${id}`,
  user_id: 'sample-student',
  title,
  due_date,
  course_id,
  source: 'syllabus',
  ...(assignment_type ? { assignment_type } : {}),
});

export const TOUR_ASSIGNMENTS: Assignment[] = [
  date('exam1', MA242, 'Exam 1', '2026-09-29', 'exam'),
  date('ps6', MA242, 'PS 6', '2026-10-14'),
  date('lab4', CS112, 'Lab 4', '2026-10-16'),
  date('exam2', MA242, 'Exam 2', EXAM_2_ISO, 'exam'),
  date('ps7', CS112, 'PS 7', '2026-10-21'),
  date('quiz4', STAT101, 'Quiz 4', '2026-10-23', 'quiz'),
  date('ps8', MA242, 'PS 8', '2026-10-28'),
  date('lab5', CS112, 'Lab 5', '2026-10-30'),
  date('quiz5', STAT101, 'Quiz 5', '2026-11-05', 'quiz'),
  date('final', MA242, 'Final exam', '2026-12-15', 'exam'),
];

/** MA 242's exams, by assignment id: the Study hub's tabs. */
export const EXAM_1_ID = 'tour-exam1';
export const EXAM_2_ID = 'tour-exam2';
export const FINAL_ID = 'tour-final';

/** The calendar's "now": Saturday 17 October 2026, 9 am. */
export const TOUR_NOW = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate(), 9, 0, 0);
