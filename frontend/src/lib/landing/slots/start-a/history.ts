/**
 * What the sample student did across the term, as the app would hold it:
 * when each lecture put its concepts on the map, and every quiz they
 * submitted, with the mastery it left the concept at. Mastery moves only at
 * a submitted quiz, so a concept's mastery on a day is the last quiz's
 * result before it, and an untested concept is unexplored (0).
 *
 * The lectures and quizzes end where the stage starts: on its Monday (12
 * October) every concept of the three courses is on the map and stands
 * exactly where the sample semester has it (../../sampleCourse: Eigenvalues
 * 31%, struggling), so the stage's map is this history's last day. The
 * term's later quizzes are not itemised; finals carries MA 242's standing
 * at the end of term.
 */
import type { GraphEdge, GraphNode } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import type { AttemptSummary } from '@/lib/quiz/types';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { CS112, MA242, STAT101 } from './term';

const id = (course: string, name: string) => `${course}:${name}`;

/** When a lecture put each concept on the map (its upload). */
const LECTURES: readonly [course: string, concept: string, on: string][] = [
  [MA242, 'Vectors', '2026-09-08'],
  [CS112, 'Big-O', '2026-09-08'],
  [STAT101, 'Probability', '2026-09-09'],
  [MA242, 'Matrices', '2026-09-10'],
  [CS112, 'Arrays', '2026-09-10'],
  [CS112, 'Linked lists', '2026-09-15'],
  [STAT101, 'Random variables', '2026-09-16'],
  [MA242, 'Vector spaces', '2026-09-17'],
  [CS112, 'Recursion', '2026-09-17'],
  [CS112, 'Sorting', '2026-09-22'],
  [STAT101, 'Normal distribution', '2026-09-23'],
  [MA242, 'Determinants', '2026-09-24'],
  [CS112, 'Hashing', '2026-09-29'],
  [STAT101, 'Sampling', '2026-09-30'],
  [MA242, 'Orthogonality', '2026-10-01'],
  [CS112, 'Binary trees', '2026-10-01'],
  [MA242, 'Eigenvalues', '2026-10-06'],
  [CS112, 'AVL rotations', '2026-10-06'],
  [STAT101, 'Confidence intervals', '2026-10-07'],
  [MA242, 'Diagonalization', '2026-10-08'],
  [CS112, 'Graphs', '2026-10-08'],
  [STAT101, 'Hypothesis testing', '2026-10-09'],
];

interface Quiz {
  course: string;
  concept: string;
  /** Submitted at (local time). */
  at: string;
  right: number;
  of: number;
  /** The concept's mastery after it (0..1). */
  to: number;
}

const quiz = (course: string, concept: string, at: string, right: number, to: number): Quiz => ({ course, concept, at, right, of: 3, to });

/** Every quiz up to the stage's Monday, oldest first. */
const QUIZZES: readonly Quiz[] = [
  quiz(MA242, 'Vectors', '2026-09-11T16:20', 3, 0.72),
  quiz(CS112, 'Big-O', '2026-09-12T11:05', 3, 0.72),
  quiz(STAT101, 'Probability', '2026-09-14T19:40', 2, 0.55),
  quiz(MA242, 'Matrices', '2026-09-18T17:10', 2, 0.55),
  quiz(CS112, 'Arrays', '2026-09-19T12:30', 2, 0.55),
  quiz(MA242, 'Vector spaces', '2026-09-24T18:00', 3, 0.78),
  quiz(MA242, 'Vectors', '2026-09-25T16:45', 3, 0.95),
  quiz(CS112, 'Big-O', '2026-09-26T11:20', 3, 0.92),
  quiz(CS112, 'Arrays', '2026-09-27T14:10', 3, 0.9),
  quiz(STAT101, 'Probability', '2026-09-28T19:30', 3, 0.88),
  quiz(STAT101, 'Random variables', '2026-09-28T19:50', 3, 0.7),
  quiz(MA242, 'Determinants', '2026-10-01T18:15', 2, 0.48),
  quiz(MA242, 'Matrices', '2026-10-02T17:30', 3, 0.86),
  quiz(CS112, 'Linked lists', '2026-10-03T12:00', 3, 0.82),
  quiz(CS112, 'Recursion', '2026-10-03T12:25', 2, 0.66),
  quiz(CS112, 'Sorting', '2026-10-04T15:40', 2, 0.58),
  quiz(STAT101, 'Normal distribution', '2026-10-04T20:05', 2, 0.52),
  quiz(MA242, 'Orthogonality', '2026-10-06T19:05', 2, 0.5),
  quiz(MA242, 'Determinants', '2026-10-08T18:20', 2, 0.6),
  quiz(MA242, 'Eigenvalues', '2026-10-09T15:50', 1, 0.31),
  quiz(CS112, 'Hashing', '2026-10-10T13:15', 2, 0.47),
  quiz(CS112, 'Binary trees', '2026-10-10T13:40', 1, 0.44),
  quiz(STAT101, 'Sampling', '2026-10-10T17:00', 1, 0.36),
  quiz(CS112, 'AVL rotations', '2026-10-11T16:30', 1, 0.24),
  quiz(STAT101, 'Confidence intervals', '2026-10-11T17:10', 0, 0.15),
];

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

const quizzesBy = (d: Date) => QUIZZES.filter((q) => atOf(q.at) <= d.getTime());

/** Each concept's mastery on `d`: its last quiz's result, else 0. */
export function masteryOn(d: Date): Map<string, number> {
  const out = new Map<string, number>();
  for (const q of quizzesBy(d)) out.set(id(q.course, q.concept), q.to);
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
 *  mastery its quizzes of the last seven days added). */
export function courseNodesOn(d: Date, course: string) {
  const end = endOf(d);
  const on = onMapBy(end);
  const mastery = masteryOn(end);
  const weekAgo = end.getTime() - 7 * 86_400_000;
  const past = quizzesBy(end);
  return LECTURES.filter(([c, n]) => c === course && on.has(id(c, n))).map(([c, name]) => {
    const nid = id(c, name);
    const mine = past.filter((q) => id(q.course, q.concept) === nid);
    const score = mastery.get(nid) ?? 0;
    let before = 0;
    let delta = 0;
    for (const q of mine) {
      if (atOf(q.at) > weekAgo) delta += q.to - before;
      before = q.to;
    }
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
  const last = new Map<string, number>();
  return quizzesBy(endOf(d)).map((q, i) => {
    const nid = id(q.course, q.concept);
    const before = last.get(nid) ?? 0;
    last.set(nid, q.to);
    const at = new Date(q.at).toISOString();
    return {
      quiz_id: `sample-quiz-${i + 1}`,
      status: 'completed',
      concept_node_id: nid,
      concept_name: q.concept,
      course_id: q.course,
      score: q.right,
      total: q.of,
      difficulty: 'medium',
      mastery_before: before,
      mastery_after: q.to,
      mastery_delta: Math.round((q.to - before) * 100) / 100,
      created_at: at,
      completed_at: at,
    };
  });
}

/** MA 242's prerequisite edges (the sample graph's), for the hub's model. */
export const courseEdges = (course: string) =>
  SAMPLE_GRAPH.edges.filter((e) => e.relationship_type === 'prerequisite' && e.source.startsWith(`${course}:`));
