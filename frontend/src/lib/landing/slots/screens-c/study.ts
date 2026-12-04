/**
 * The Study hub's reading of MA 242 for the screens rail (variant c): the
 * course's concepts as the hub's own model reads them off the graph
 * (components/study/studyModel `conceptsForCourse`), Exam 2's concepts by the
 * hub's own rule (`readinessBand`, `examScope`, from a topic outline that puts
 * five of the course's concepts on it) and the figure by `readiness`. Nothing
 * is computed here that the hub does not compute itself.
 *
 * The rail reads the semester on Saturday, after the quiz: the thread concept
 * (Eigenvalues) is where Grow left it, the visitor's result or the
 * recording's (bodies/stage/story `growTarget`). Its change is the week's only
 * one, so the trend chip is that quiz and nothing else.
 */
import { conceptsForCourse, examScope, readiness, readinessBand, type Concept, type ExamTopic } from '@/components/study/studyModel';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_COURSE_CODE, THREAD_COURSE_ID, THREAD_START_MASTERY, withThreadMastery } from '@/lib/landing/thread';
import { at, EXAM_2, TODAY } from './semester';

/** What MA 242's outline puts on Exam 2 (Exam 1 had vectors and matrices). */
export const EXAM_2_CONCEPTS = ['Vector spaces', 'Determinants', 'Orthogonality', 'Eigenvalues', 'Diagonalization'] as const;

const OUTLINE: ExamTopic[] = EXAM_2_CONCEPTS.map((name) => ({ node_id: `${THREAD_COURSE_ID}:${name}`, assessment_ids: [EXAM_2.id] }));

/** Every sample node on Saturday, the thread concept at `store`'s result and
 *  studied this morning (the quiz). */
export function saturdayNodes(store: number) {
  const after = growTarget(store);
  return withThreadMastery(SAMPLE_GRAPH.nodes, after).map((n) =>
    n.id === THREAD_CONCEPT_ID ? { ...n, last_studied_at: at(17, 9, 40) } : n,
  );
}

/** MA 242's concepts as the hub reads them on Saturday. */
export function courseConcepts(store: number): Concept[] {
  const after = growTarget(store);
  const nodes = saturdayNodes(store)
    .filter((n) => n.course_id === THREAD_COURSE_ID)
    .map((n) => ({
      ...n,
      // The graph read's field names (lib/api getGraph), which the hub reads.
      concept_name: n.name,
      week_delta: n.id === THREAD_CONCEPT_ID ? after - THREAD_START_MASTERY : 0,
    }));
  return conceptsForCourse(nodes, SAMPLE_GRAPH.edges, THREAD_COURSE_ID, TODAY);
}

/** The band's props: "Ready for Exam 2", its concepts, the figure and trend. */
export function examReadiness(store: number) {
  const band = readinessBand(courseConcepts(store), OUTLINE, EXAM_2, THREAD_COURSE_CODE, TODAY);
  return { ...band, ready: readiness(band.concepts) };
}

/** Exam 2's scope on the roadmap ("5 concepts on Exam 2"). */
export function examTwoScope(topics: Concept[]) {
  return examScope(topics, OUTLINE, EXAM_2);
}
