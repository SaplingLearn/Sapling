/**
 * MA 242's knowledge tree as the Features deck's Knowledge tree card plays
 * it (components/landing-v5/bodies/stage/features/art/tree): the sample
 * semester's Linear Algebra (lib/landing/sampleCourse), its hub and its seven
 * concepts, coloured by mastery, with the history its Eigenvalues card
 * lists. Fixture data, never a real account; typed as the dashboard's own
 * graph and concept card take it.
 *
 * The story is the stage's (lib/landing/bodies/stage/story): Eigenvalues
 * struggling at 26%, a tutor session on it on Wednesday, then Saturday's
 * quiz, the recorded run, two right of three, which the app's own rule
 * takes to 47%, learning. Its first quiz, the week before, took it from 8%
 * to 26% by the same rule (two right of three again).
 *
 * Dates are days before the visitor's clock (`treeDemo(now)`), so the card
 * always reads as today's: "Studied 3 days ago", then "Studied today".
 */
import type { Session } from '@/lib/api';
import type { GraphEdge, GraphNode } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import type { AttemptSummary } from '@/lib/quiz/types';
import { RECORDED_OUTCOMES, RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';

/** The concept the pointer looks at last: what Eigenvalues leads to. */
export const TREE_NEXT_ID = `${THREAD_COURSE_ID}:Diagonalization`;

/** The tutor session on Eigenvalues (the stage's Wednesday), days ago. */
const TUTORED_DAYS_AGO = 3;
/** The first quiz on it, the week before, days ago. */
const FIRST_QUIZ_DAYS_AGO = 9;
/** Where the first quiz found it (unexplored) and left it (the sample's 26%). */
const FIRST_QUIZ = { before: 0.08, after: RECORDED_RUN.before, right: 2 } as const;

const DAY = 86_400_000;

/** Late afternoon `days` days before `nowMs` (local). */
function daysAgo(nowMs: number, days: number): string {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  d.setHours(16, 40, 0, 0);
  return new Date(Math.min(d.getTime(), nowMs - DAY / 2)).toISOString();
}

const attempt = (id: string, at: string, right: number, before: number, after: number): AttemptSummary => ({
  quiz_id: `tree-quiz-${id}`,
  status: 'completed',
  concept_node_id: THREAD_CONCEPT_ID,
  concept_name: THREAD_CONCEPT,
  course_id: THREAD_COURSE_ID,
  score: right,
  total: RECORDED_OUTCOMES.length,
  difficulty: 'medium',
  mastery_before: before,
  mastery_after: after,
  p_delta: Math.round((after - before) * 100) / 100,
  created_at: at,
  completed_at: at,
});

export interface TreeState {
  nodes: GraphNode[];
  /** Finished quizzes, as the concept card lists them. */
  attempts: AttemptSummary[];
}

export interface TreeDemo {
  edges: GraphEdge[];
  /** The tutor sessions the card lists under its quizzes. */
  sessions: Session[];
  /** Before Saturday's quiz: Eigenvalues struggling. */
  before: TreeState;
  /** Once it lands: Eigenvalues learning, studied today, the quiz listed. */
  after: TreeState;
}

/** MA 242, its tree and the card's history, against the clock at `nowMs`. */
export function treeDemo(nowMs: number): TreeDemo {
  const course = SAMPLE_GRAPH.nodes.filter((n) => n.course_id === THREAD_COURSE_ID);
  const ids = new Set(course.map((n) => n.id));
  const edges = SAMPLE_GRAPH.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  const tutored = daysAgo(nowMs, TUTORED_DAYS_AGO);
  const now = new Date(nowMs).toISOString();
  const thread = (mastery: number, studied: string) => (n: GraphNode): GraphNode =>
    n.id === THREAD_CONCEPT_ID ? { ...n, mastery_score: mastery, mastery_tier: tierFor(mastery), last_studied_at: studied } : n;
  const first = attempt('first', daysAgo(nowMs, FIRST_QUIZ_DAYS_AGO), FIRST_QUIZ.right, FIRST_QUIZ.before, FIRST_QUIZ.after);
  const saturday = attempt(
    'saturday',
    now,
    RECORDED_OUTCOMES.filter(Boolean).length,
    RECORDED_RUN.before,
    RECORDED_RUN.after,
  );
  return {
    edges,
    sessions: [
      {
        id: 'tree-session-eigenvalues',
        topic: THREAD_CONCEPT,
        mode: 'socratic',
        course_id: THREAD_COURSE_ID,
        started_at: tutored,
        ended_at: tutored,
        message_count: 14,
        is_active: false,
      },
    ],
    before: { nodes: course.map(thread(RECORDED_RUN.before, tutored)), attempts: [first] },
    after: { nodes: course.map(thread(RECORDED_RUN.after, now)), attempts: [saturday, first] },
  };
}

/** What the card's head says of the course. */
export const TREE_COURSE_CODE = THREAD_COURSE_CODE;
