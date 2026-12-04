/**
 * Monday's calendar: the sample semester's dates, as the calendar API returns
 * them (lib/api's Assignment, each marked as read off a syllabus), for the
 * app's own calendar model (calendar/v2/calendarModel: toItems, agendaOf) and
 * Agenda view. Nothing here is fetched.
 *
 * The three courses are the sample semester's (lib/landing/sampleCourse), so
 * each date carries the same course colour the graph draws its course in.
 * "Today" is the Monday the page's week starts on (./week), the day the
 * syllabus goes in: this week's two dates, then next week's three, Exam 2
 * first among them. Nothing is past, so the Agenda has no "Earlier" fold.
 */
import { agendaOf, toItems, type AgendaGroup, type CalItem } from '@/components/calendar/v2/calendarModel';
import type { Assignment, EnrolledCourse } from '@/lib/api';
import { EXAM_DAY_ISO, MONDAY } from './week';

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
  enrolled_at: '2027-01-19',
  term: 'Spring 2027',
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

const ASSIGNMENTS = [
  date('ps6', 'sample-ma242', 'Problem set 6', '2027-03-03'),
  date('lab4', 'sample-cs112', 'Lab 4: linked lists', '2027-03-05'),
  date('exam2', 'sample-ma242', 'Exam 2', EXAM_DAY_ISO, 'exam'),
  date('ps7', 'sample-cs112', 'Problem set 7: hashing', '2027-03-10'),
  date('quiz4', 'sample-stat101', 'Quiz 4', '2027-03-12', 'quiz'),
];

/** The calendar's "today": the Monday the week starts on. */
export const CALENDAR_TODAY = MONDAY;

/** The dates as the calendar draws them, soonest first. */
export const CALENDAR_ITEMS: CalItem[] = toItems(ASSIGNMENTS, COURSES);

/** The Agenda view's groups (this week, next week, later) and the past. */
export const CALENDAR_AGENDA: { earlier: CalItem[]; groups: AgendaGroup[] } = agendaOf(CALENDAR_ITEMS, CALENDAR_TODAY);
