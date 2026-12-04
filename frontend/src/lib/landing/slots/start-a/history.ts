/**
 * The sample term as the app would hold it on any day: the map's concepts
 * (./events' lectures), each concept's mastery, and the quiz history, all
 * worked out from ./events with the app's own mastery rule (./masteryAfter).
 * A concept's mastery on a day is where its last quiz or tutor turn left
 * it; a concept nothing has moved is unexplored (0).
 */
import type { GraphEdge, GraphNode } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import type { AttemptSummary } from '@/lib/quiz/types';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { EVENTS, LECTURES, type TermEvent } from './events';
import { masteryAfter, masteryAfterTutor } from './masteryAfter';

const id = (course: string, name: string) => `${course}:${name}`;

/** One event with the mastery before and after it. */
export type Step = TermEvent & { before: number; to: number };

/** Every event in order, each with the mastery it found and left. */
export const STEPS: readonly Step[] = (() => {
  const now = new Map<string, number>();
  return EVENTS.map((e) => {
    const key = id(e.course, e.concept);
    const before = now.get(key) ?? 0;
    const to = e.kind === 'quiz' ? masteryAfter(before, e.right, e.of) : masteryAfterTutor(before, e.delta);
    now.set(key, to);
    return { ...e, before, to };
  });
})();

type QuizStep = Step & { kind: 'quiz'; of: number; right: number };
const isQuiz = (s: Step): s is QuizStep => s.kind === 'quiz';

/** MA 242 at the end of term, after the quizzes the page does not list. */
export const FINALS_MASTERY: Readonly<Record<string, number>> = {
  Vectors: 0.97,
  Matrices: 0.93,
  'Vector spaces': 0.9,
  Determinants: 0.84,
  Orthogonality: 0.79,
  Eigenvalues: 0.74,
  Diagonalization: 0.58,
};

/** The end of a day: a stop is seen in the evening, after that day's quiz. */
const endOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59);

const atOf = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00` : iso).getTime();

const onMapBy = (d: Date) => new Set(LECTURES.filter(([, , on]) => atOf(on) <= d.getTime()).map(([c, n]) => id(c, n)));

const stepsBy = (d: Date) => STEPS.filter((s) => atOf(s.at) <= d.getTime());

/** Each concept's mastery at `d`: where its last event left it, else 0. */
export function masteryOn(d: Date): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of stepsBy(d)) out.set(id(s.course, s.concept), s.to);
  return out;
}

/** The knowledge graph as it stood at the end of `d`: the concepts lectures
 *  had put on it, each at its mastery then, the hubs of the courses with
 *  any, and the edges among them (the sample graph's own). With `course`,
 *  that course's part alone. */
export function graphOn(d: Date, course?: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const end = endOf(d);
  const on = new Set([...onMapBy(end)].filter((n) => !course || n.startsWith(`${course}:`)));
  const mastery = masteryOn(end);
  const courses = new Set([...on].map((n) => n.split(':')[0]));
  const nodes = SAMPLE_GRAPH.nodes
    .filter((n) => (n.is_subject_root ? courses.has(n.course_id) : on.has(n.id)))
    .map((n) => {
      if (n.is_subject_root) return n;
      const m = mastery.get(n.id) ?? 0;
      return { ...n, mastery_score: m, mastery_tier: tierFor(m) };
    });
  const kept = new Set(nodes.map((n) => n.id));
  return { nodes, edges: SAMPLE_GRAPH.edges.filter((e) => kept.has(e.source) && kept.has(e.target)) };
}

/** One course's concepts on `d` in the shape the graph read returns (what
 *  the Study hub's model reads: concept_name, the tier, week_delta = the
 *  mastery its last seven days' events added, last_studied_at its last). */
export function courseNodesOn(d: Date, course: string) {
  const end = endOf(d);
  const on = onMapBy(end);
  const mastery = masteryOn(end);
  const weekAgo = end.getTime() - 7 * 86_400_000;
  const past = stepsBy(end);
  return LECTURES.filter(([c, n]) => c === course && on.has(id(c, n))).map(([c, name]) => {
    const nid = id(c, name);
    const mine = past.filter((s) => id(s.course, s.concept) === nid);
    const score = mastery.get(nid) ?? 0;
    const delta = mine.filter((s) => atOf(s.at) > weekAgo).reduce((sum, s) => sum + s.to - s.before, 0);
    return {
      id: nid,
      course_id: c,
      concept_name: name,
      mastery_score: score,
      mastery_tier: tierFor(score),
      week_delta: Math.round(delta * 100) / 100,
      last_studied_at: mine.length ? mine[mine.length - 1].at : null,
    };
  });
}

/** The quizzes submitted by the end of `d`, as the quiz history returns them. */
export function attemptsBy(d: Date): AttemptSummary[] {
  return stepsBy(endOf(d))
    .filter(isQuiz)
    .map((s, i) => {
      const at = new Date(s.at).toISOString();
      return {
        quiz_id: `sample-quiz-${i + 1}`,
        status: 'completed',
        concept_node_id: id(s.course, s.concept),
        concept_name: s.concept,
        course_id: s.course,
        score: s.right,
        total: s.of,
        difficulty: 'medium',
        mastery_before: s.before,
        mastery_after: s.to,
        mastery_delta: Math.round((s.to - s.before) * 100) / 100,
        created_at: at,
        completed_at: at,
      };
    });
}

/** MA 242's prerequisite edges (the sample graph's), for the hub's model. */
export const courseEdges = (course: string) =>
  SAMPLE_GRAPH.edges.filter((e) => e.relationship_type === 'prerequisite' && e.source.startsWith(`${course}:`));
