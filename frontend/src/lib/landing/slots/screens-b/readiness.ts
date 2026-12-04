/**
 * The desk's readiness figure (screens variant b): the Study hub's
 * "Ready for Exam 2" over the concepts MA 242's Exam 2 covers (the study
 * guide's four sections, lib/landing/guide), each where the sample semester
 * has it (sampleCourse), as the hub's own model shapes a concept
 * (components/study/studyModel Concept) and scores it (`readiness`: mean
 * mastery, and the points it moved this week).
 *
 * Eigenvalues is where the stage's Grow left it on Saturday: the recorded
 * run's, or the visitor's own once they have submitted the quiz (the thread
 * store, through stage/story `growTarget`). It is the only concept that
 * moved this week, so this week's trend is that move over the four.
 */
import { readiness, type Concept, type Status } from '@/components/study/studyModel';
import { tierFor } from '@/lib/graph/nodeStyle';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';

/** The exam's concepts, in the guide's order. */
const EXAM_CONCEPTS = ['Eigenvalues', 'Diagonalization', 'Determinants', 'Vector spaces'];

/** The graph's tiers in the hub's words (studyModel's TIER). */
const STATUS: Record<ReturnType<typeof tierFor>, Status> = {
  mastered: 'mastered',
  learning: 'progress',
  struggling: 'review',
  unexplored: 'new',
};

function concept(name: string, score: number, weekDelta: number): Concept {
  const st = STATUS[tierFor(score)];
  return {
    id: `${THREAD_COURSE_ID}:${name}`,
    name,
    st,
    m: st === 'new' ? 0 : Math.round(score * 100),
    lastStudied: null,
    pre: [],
    post: [],
    step: 0,
    group: '',
    gap: '',
    weekDelta,
  };
}

/** The band's props for the thread store's mastery (`store`). */
export function deskReadiness(store: number) {
  const concepts = EXAM_CONCEPTS.map((name) => {
    const id = `${THREAD_COURSE_ID}:${name}`;
    if (id === THREAD_CONCEPT_ID) {
      const after = growTarget(store);
      return concept(name, after, after - THREAD_START_MASTERY);
    }
    const node = SAMPLE_GRAPH.nodes.find((n) => n.id === id);
    if (!node) throw new Error(`The sample semester has no ${id}`);
    return concept(name, node.mastery_score, 0);
  });
  return { label: 'Ready for Exam 2', concepts, ready: readiness(concepts) };
}
