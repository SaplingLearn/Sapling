/**
 * The dashboard page of the app tour (stage slot "screens", variant a): what
 * the dashboard loads for the sample student, in the shapes its own loader
 * returns (components/screens/Dashboard useDashboardData), so its own Today
 * column derives the plan and the streak. Nothing here is fetched.
 *
 * The day is the stage's Saturday: the student has had a tutor session on
 * Eigenvalues this morning and studied it (the quiz above), so the plan's
 * two items are ticked, and MA 242's Exam 2 is three days out. The week has
 * three study days, Thursday to today; no best streak is claimed.
 */
import type { Assignment, Session } from '@/lib/api';
import type { GraphNode } from '@/lib/data';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_ID, withThreadMastery } from '@/lib/landing/thread';
import { COURSES } from '@/lib/landing/slots/more-a/semester';
import { TOUR_ASSIGNMENTS } from './calendar';
import { STUDIED_AT } from './study';

/** The dashboard's "now": the stage's Saturday, in the afternoon. */
export const DASH_NOW = new Date(2026, 9, 17, 16, 0).getTime();

/** The term's graph, Eigenvalues at `store` and studied this morning. */
export function dashNodes(store: number): GraphNode[] {
  return withThreadMastery(SAMPLE_GRAPH.nodes, store).map((n) =>
    n.id === THREAD_CONCEPT_ID ? { ...n, last_studied_at: STUDIED_AT } : n,
  );
}

/** This morning's tutor session (the tour's Tutor page is its recording). */
export const DASH_SESSIONS: Session[] = [
  {
    id: 'tour-session-eigenvalues',
    topic: THREAD_CONCEPT,
    mode: 'socratic',
    course_id: THREAD_COURSE_ID,
    started_at: '2026-10-17T10:05:00',
    ended_at: '2026-10-17T10:40:00',
    message_count: 14,
    is_active: false,
  },
];

type DatedAssignment = Assignment & { due_date: string };

const CODE = new Map(COURSES.map((c) => [c.course_id, c.course_code]));

/** The calendar's dated work from today on, with its course's code, as
 *  /api/calendar/upcoming sends it. */
export const DASH_ASSIGNMENTS: DatedAssignment[] = TOUR_ASSIGNMENTS.filter(
  (a): a is DatedAssignment => !!a.due_date && a.due_date >= '2026-10-17',
).map((a) => ({ ...a, course_code: CODE.get(a.course_id ?? '') }));

/** Days with study this week (Thursday to today). */
export const DASH_XP_DAYS = new Set(['2026-10-15', '2026-10-16', '2026-10-17']);

/** The dashboard's stats, counted off the graph as the graph API counts them. */
export function dashStats(nodes: GraphNode[]) {
  const concepts = nodes.filter((n) => !n.is_subject_root);
  const count = (tier: GraphNode['mastery_tier']) => concepts.filter((n) => n.mastery_tier === tier).length;
  return {
    streak: DASH_XP_DAYS.size,
    mastered: count('mastered'),
    total: concepts.length,
    learning: count('learning'),
    struggling: count('struggling'),
    unexplored: count('unexplored'),
  };
}

/** A course id as its code ("MA 242"). */
export const dashCourseLabel = (id: string | null | undefined) => (id ? (CODE.get(id) ?? null) : null);
