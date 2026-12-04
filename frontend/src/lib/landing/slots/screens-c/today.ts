/**
 * The dashboard's Today cards for the screens rail (variant c): what the
 * Dashboard hands its right column (components/dashboard/TodayColumn) on
 * Saturday morning, after the loop's quiz. The column builds the plan
 * itself (`buildTodayPlan`) from the student's sessions, graph and dated
 * work; nothing here writes a plan:
 *
 *   - the latest tutor session (Wednesday's, on Eigenvalues: the Ask step)
 *     was not today, so it is "Resume Eigenvalues", left off 3 days ago;
 *   - the weak spot is the concept studied today, Eigenvalues (the quiz),
 *     so its quiz is ticked: "reviewed today";
 *   - no deadline is within three days (Exam 2 is Tuesday night), so none
 *     takes a slot.
 *
 * The streak strip counts a day with any study (./daily's days): Monday
 * to Saturday, six in a row. The courses card's rows are the Dashboard's
 * own reading of the graph (`courseProgressFor`), one per sample course.
 */
import type { Session } from '@/lib/api';
import { getWeekDays, relativeTime } from '@/components/dashboard/dashboardModel';
import { courseProgressFor } from '@/components/graph/CoursesKey';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';
import { STUDIED_DAYS } from './daily';
import { at, EXAM_2, MA242, TODAY } from './semester';
import { saturdayNodes } from './study';

const session = (id: string, topic: string, started: string, ended: string): Session => ({
  id,
  topic,
  mode: 'socratic',
  course_id: THREAD_COURSE_ID,
  started_at: started,
  ended_at: ended,
  message_count: 14,
  is_active: false,
});

/** Newest first, as the sessions read returns them. */
const SESSIONS: Session[] = [
  session('sample-session-wed', THREAD_CONCEPT, at(14, 19, 5), at(14, 19, 39)),
  session('sample-session-mon', 'Determinants', at(12, 20, 2), at(12, 20, 16)),
];

/** MA 242's dated work, as the upcoming read returns it. */
const ASSIGNMENTS = [
  { id: 'sample-ma242-exam2', user_id: 'sample-student', title: EXAM_2.title, due_date: EXAM_2.iso, assignment_type: 'exam', course_id: THREAD_COURSE_ID, course_code: THREAD_COURSE_CODE },
  { id: 'sample-ma242-ps8', user_id: 'sample-student', title: 'PS 8', due_date: '2026-10-28', assignment_type: 'homework', course_id: THREAD_COURSE_ID, course_code: THREAD_COURSE_CODE },
];

const midnight = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate());
const NOW = TODAY.getTime();

/** TodayColumn's props on Saturday, the thread concept at `store`'s result. */
export function todayProps(store: number) {
  const nodes = saturdayNodes(store);
  const concepts = nodes.filter((n) => !n.is_subject_root);
  const count = (tier: string) => concepts.filter((n) => n.mastery_tier === tier).length;
  const courses = nodes
    .filter((n) => n.is_subject_root)
    .map((n) => ({ course_id: n.course_id, course_code: n.name.split(' - ')[0], course_name: n.name.split(' - ')[1] ?? n.name, color: n.color }));
  return {
    courses: courseProgressFor(courses, nodes),
    sessions: SESSIONS,
    nodes,
    assignments: ASSIGNMENTS,
    hasCourses: true,
    stats: {
      streak: STUDIED_DAYS.length,
      mastered: count('mastered'),
      total: concepts.length,
      learning: count('learning'),
      struggling: count('struggling'),
      unexplored: count('unexplored'),
    },
    xpDays: new Set(STUDIED_DAYS),
    today: midnight,
    weekDays: getWeekDays(midnight),
    nowMs: NOW,
    courseLabel: (id: string | null | undefined) => (id === MA242.course_id ? MA242.course_code : null),
    relTime: (iso: string | null | undefined) => relativeTime(iso, NOW),
  };
}
