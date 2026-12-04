/**
 * The sample semester the semester timeline walks (components/landing-v5/
 * bodies/stage/slots/start/A.tsx): fall 2026, Week 1 to finals, on the same
 * three courses the sample graph draws (../../sampleCourse). Fixed, local
 * calendar days, so the page reads the same whenever and wherever it opens.
 *
 * It agrees with the stage above it. MA 242's Exam 2 is the stage's (its
 * study guide's due date, ../../bodies/stage/guide: Tuesday 20 October), so
 * the stage's week (Monday the map, Wednesday the tutor, Saturday the quiz
 * and the guide) is week 6 here and the exam falls in week 7. The guide stop
 * is that same Saturday's guide.
 *
 * The dates are the ones the syllabi would give the calendar (lib/api's
 * Assignment, each marked as read off a syllabus, its type "other" as the
 * upload saves it, backend/services/documents/persistence.py
 * `_save_orchestrator_syllabus`, so the calendar reads exam or quiz off the
 * title). Around Exam 2 they are the page's shared dates (the 'more' slot's
 * calendar, ../more-c/calendar): PS 6 MA 242 Wed 14, Lab 4 CS 112 Fri 16,
 * Exam 2 Tue 20, PS 7 CS 112 Wed 21, Quiz 4 STAT 101 Fri 23, PS 8 MA 242
 * Wed 28 October. The weeks before are filled in at the same rhythm (MA 242
 * a problem set each Wednesday, STAT 101 a quiz every other Friday, CS 112's
 * labs on Fridays), never three things in a week with an exam in it, so the
 * Semester view's "Busiest" mark lands on Exam 2's week, as it would.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';
import { STAGE_GUIDE, STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';

const DAY_MS = 86_400_000;

/** Local midnight of a calendar day (month is 1-based). */
export const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);

const midnight = (d: Date) => day(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** The Monday of week 1. */
export const TERM_START = day(2026, 9, 7);
export const TERM_NAME = 'Fall 2026';

/** The week of the semester a day falls in (1-based). Whole days, so the
 *  hour lost or gained at a clock change never moves a day a week. */
export function weekOf(d: Date): number {
  const days = Math.round((midnight(d).getTime() - TERM_START.getTime()) / DAY_MS);
  return Math.floor(days / 7) + 1;
}

/** MA 242's Exam 2: the stage's. */
export const EXAM_2_ISO: string = STAGE_GUIDE.due_date ?? '';

/** The day each stop is seen on: the syllabus goes in on the first class,
 *  the map is three weeks of lectures (the Friday of week 3), the quizzes are a week of them (the
 *  Friday before the stage's Monday, so its masteries are the stage's), the
 *  guide is the stage's Saturday, and finals start on the Monday. */
export const STOP_DAY = {
  syllabus: day(2026, 9, 8),
  map: day(2026, 9, 25),
  quizzes: day(2026, 10, 9),
  guide: STAGE_GUIDE_READ_ON,
  finals: day(2026, 12, 14),
} as const;

export type StopKey = keyof typeof STOP_DAY;

/** The map as the first three Fridays left it, the last the map stop's day. */
export const MAP_WEEKS = [day(2026, 9, 11), day(2026, 9, 18), STOP_DAY.map] as const;

export const MA242 = 'sample-ma242';
export const CS112 = 'sample-cs112';
export const STAT101 = 'sample-stat101';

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
  enrolled_at: '2026-09-07',
  term: TERM_NAME,
});

export const COURSES: EnrolledCourse[] = [
  course(CS112, 'CS 112', 'Data Structures'),
  course(MA242, 'MA 242', 'Linear Algebra'),
  course(STAT101, 'STAT 101', 'Statistics'),
];

const date = (id: string, course_id: string, title: string, due_date: string): Assignment & { source: string } => ({
  id,
  user_id: 'sample-student',
  title,
  due_date,
  course_id,
  source: 'syllabus',
  assignment_type: 'other',
});

/** Every date the three syllabi give, soonest first. */
export const SYLLABUS_DATES = [
  date('ma-ps1', MA242, 'PS 1', '2026-09-09'),
  date('stat-quiz1', STAT101, 'Quiz 1', '2026-09-11'),
  date('ma-ps2', MA242, 'PS 2', '2026-09-16'),
  date('cs-lab1', CS112, 'Lab 1', '2026-09-18'),
  date('ma-ps3', MA242, 'PS 3', '2026-09-23'),
  date('cs-lab2', CS112, 'Lab 2', '2026-09-25'),
  date('stat-quiz2', STAT101, 'Quiz 2', '2026-09-25'),
  date('ma-exam1', MA242, 'Exam 1', '2026-09-29'),
  date('ma-ps4', MA242, 'PS 4', '2026-09-30'),
  date('ma-ps5', MA242, 'PS 5', '2026-10-07'),
  date('cs-lab3', CS112, 'Lab 3', '2026-10-09'),
  date('stat-quiz3', STAT101, 'Quiz 3', '2026-10-09'),
  date('ma-ps6', MA242, 'PS 6', '2026-10-14'),
  date('cs-lab4', CS112, 'Lab 4', '2026-10-16'),
  date('ma-exam2', MA242, 'Exam 2', EXAM_2_ISO),
  date('cs-ps7', CS112, 'PS 7', '2026-10-21'),
  date('stat-quiz4', STAT101, 'Quiz 4', '2026-10-23'),
  date('ma-ps8', MA242, 'PS 8', '2026-10-28'),
  date('cs-project', CS112, 'Project', '2026-12-11'),
  date('stat-final', STAT101, 'Final exam', '2026-12-15'),
  date('ma-final', MA242, 'Final exam', '2026-12-17'),
];
