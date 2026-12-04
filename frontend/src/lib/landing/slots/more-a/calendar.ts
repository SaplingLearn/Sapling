/**
 * The calendar pane's dates: October in the sample semester, as the calendar
 * API returns them (lib/api's Assignment, each read off a syllabus), for the
 * app's own calendar model (calendar/v2/calendarModel) and views. Nothing
 * here is fetched.
 *
 * "Today" is the stage's Saturday (./semester), so MA 242's Exam 2 on the
 * Tuesday after is three days out, as everywhere else on the page. The
 * month view shows October whole, past dates included, as the app's does;
 * the phone shows the Agenda, the calendar's default view, with what is
 * still ahead.
 *
 * The dates the page shares (lib/landing/slots/more-c/calendar) are here as
 * they are there: MA 242's PS 6 on Wednesday 14, CS 112's Lab 4 on Friday
 * 16, Exam 2 on Tuesday 20, CS 112's PS 7 on Wednesday 21, STAT 101's Quiz 4
 * on Friday 23 and MA 242's PS 8 on Wednesday 28; the rest of October is
 * added around them, and MA 242's Quiz 3 is the one its gradebook has.
 *
 * Titles are as short as a course's own syllabus writes them (PS 6, Lab 4),
 * one name per kind of work in each course, so the month view's pills, as narrow as the app draws them in a
 * pane this size, show them whole rather than "Proble…".
 */
import {
  agendaOf, monthCells, monthLine, monthTitle, toItems, type AgendaGroup, type CalItem, type DayCell,
} from '@/components/calendar/v2/calendarModel';
import type { Assignment } from '@/lib/api';
import { COURSES, EXAM_2_ISO, MA242, TODAY } from './semester';

const CS112 = 'sample-cs112';
const STAT101 = 'sample-stat101';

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
  date('cs-lab2', CS112, 'Lab 2', '2026-10-02'),
  date('st-ps3', STAT101, 'PS 3', '2026-10-06'),
  date('ma-ps5', MA242.course_id, 'PS 5', '2026-10-07'),
  date('ma-quiz3', MA242.course_id, 'Quiz 3', '2026-10-08', 'quiz'),
  date('cs-lab3', CS112, 'Lab 3', '2026-10-09'),
  date('ma-ps6', MA242.course_id, 'PS 6', '2026-10-14'),
  date('cs-lab4', CS112, 'Lab 4', '2026-10-16'),
  date('ma-exam2', MA242.course_id, 'Exam 2', EXAM_2_ISO, 'exam'),
  date('cs-ps7', CS112, 'PS 7', '2026-10-21'),
  date('st-quiz4', STAT101, 'Quiz 4', '2026-10-23', 'quiz'),
  date('ma-ps8', MA242.course_id, 'PS 8', '2026-10-28'),
  date('cs-lab5', CS112, 'Lab 5', '2026-10-30'),
  date('st-quiz5', STAT101, 'Quiz 5', '2026-11-05', 'quiz'),
];

/** Every date, soonest first, each in its course's colour. */
export const CALENDAR_ITEMS: CalItem[] = toItems(ASSIGNMENTS, COURSES);

/** The month view: six Monday-first weeks around October. */
export const MONTH_CELLS: DayCell[] = monthCells(TODAY, CALENDAR_ITEMS, TODAY);
export const MONTH_TITLE = monthTitle(TODAY);
/** "11 due in October, 1 of them an exam". */
export const MONTH_LINE = monthLine(TODAY, CALENDAR_ITEMS);

/** The Agenda's groups: what is still ahead of the Saturday. */
export const AGENDA_GROUPS: AgendaGroup[] = agendaOf(CALENDAR_ITEMS, TODAY).groups;

export const CALENDAR_SUMMARY =
  'The calendar’s month view for October: MA 242’s Exam 2 on Tuesday the 20th, three days after today, among problem sets, labs and quizzes read off three syllabi.';
