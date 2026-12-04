/**
 * The calendar page of the app tour (stage slot "screens", variant a): the
 * semester of the student in the gallery screenshots (Maya Ellis, Spring
 * 2026: CS101, MATH210, BIO110, ENG150), so the one live page in the window
 * reads as the same student as the pictures around it. The dates are as the
 * calendar API returns them (lib/api's Assignment, each read off a syllabus)
 * for the app's own calendar page (calendar/v2/CalendarV2). Nothing here is
 * fetched.
 *
 * Each course carries the colour the screenshots draw it in, as a course
 * token (CS101 blue, MATH210 orange, BIO110 green, ENG150 purple). "Today"
 * is a Monday; nothing is past, so the Agenda draws no "Earlier" fold.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';

const course = (course_id: string, course_code: string, course_name: string, color: string): EnrolledCourse => ({
  enrollment_id: `${course_id}-enrollment`,
  course_id,
  course_code,
  course_name,
  school: '',
  department: '',
  color,
  nickname: null,
  node_count: 0,
  enrolled_at: '2026-01-20',
  term: 'Spring 2026',
});

export const TOUR_COURSES: EnrolledCourse[] = [
  course('tour-cs101', 'CS101', 'Introduction to Computer Science', 'var(--c-sky)'),
  course('tour-math210', 'MATH210', 'Linear Algebra', 'var(--c-rust)'),
  course('tour-bio110', 'BIO110', 'Cell Biology', 'var(--c-sage)'),
  course('tour-eng150', 'ENG150', 'College Writing', 'var(--c-plum)'),
];

const date = (id: string, course_id: string, title: string, due_date: string, assignment_type?: string): Assignment & { source: string } => ({
  id: `tour-${id}`,
  user_id: 'tour-student',
  title,
  due_date,
  course_id,
  source: 'syllabus',
  ...(assignment_type ? { assignment_type } : {}),
});

export const TOUR_ASSIGNMENTS: Assignment[] = [
  date('ps6', 'tour-math210', 'Problem set 6: eigenvectors', '2026-03-11'),
  date('lab4', 'tour-cs101', 'Lab 4: recursion', '2026-03-12'),
  date('lab3', 'tour-bio110', 'Lab report 3', '2026-03-13'),
  date('exam2', 'tour-math210', 'Exam 2', '2026-03-17', 'exam'),
  date('ps5', 'tour-cs101', 'Problem set 5: linked lists', '2026-03-19'),
  date('essay2', 'tour-eng150', 'Essay 2 draft', '2026-03-20'),
  date('quiz4', 'tour-bio110', 'Quiz 4', '2026-03-23', 'quiz'),
  date('midterm', 'tour-cs101', 'Midterm', '2026-03-25', 'exam'),
];

/** The calendar's "now": Monday 9 March 2026, 9 am. */
export const TOUR_NOW = new Date(2026, 2, 9, 9, 0, 0);
