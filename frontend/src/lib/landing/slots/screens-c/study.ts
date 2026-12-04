/**
 * The Study hub's readiness figure for the screens rail (variant c): MA 242's
 * concepts as the hub's own model reads them off the graph
 * (components/study/studyModel `conceptsForCourse`), scoped to Exam 2 by the
 * hub's own rule (`readinessBand`, from a topic outline that puts five of the
 * course's concepts on it) and averaged by `readiness`. Nothing is computed
 * here that the hub does not compute itself.
 *
 * The rail reads the semester on the stage's Saturday, after the quiz: the
 * thread concept (Eigenvalues) is where Grow left it, the visitor's result or
 * the recording's (bodies/stage/story `growTarget`). Its change is the week's
 * only one, so the trend chip is that quiz and nothing else.
 */
import { conceptsForCourse, readiness, readinessBand, type Concept, type ExamTopic } from '@/components/study/studyModel';
import { SATURDAY, EXAM_DAY_ISO } from '@/lib/landing/bodies/week/week';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_COURSE_CODE, THREAD_COURSE_ID, THREAD_START_MASTERY, withThreadMastery } from '@/lib/landing/thread';

/** The exam every tile counts towards. */
export const EXAM_2 = { id: 'sample-exam2', title: 'Exam 2', iso: EXAM_DAY_ISO } as const;

/** What MA 242's outline puts on Exam 2 (Exam 1 had vectors and matrices). */
export const EXAM_2_CONCEPTS = ['Vector spaces', 'Determinants', 'Orthogonality', 'Eigenvalues', 'Diagonalization'] as const;

const OUTLINE: ExamTopic[] = EXAM_2_CONCEPTS.map((name) => ({ node_id: `${THREAD_COURSE_ID}:${name}`, assessment_ids: [EXAM_2.id] }));

/** MA 242's concepts as the hub reads them on Saturday, the thread concept
 *  at `mastery` (0..1) and its change this week the quiz's. */
export function courseConcepts(store: number): Concept[] {
  const after = growTarget(store);
  const nodes = withThreadMastery(SAMPLE_GRAPH.nodes, after)
    .filter((n) => n.course_id === THREAD_COURSE_ID)
    .map((n) => ({
      ...n,
      // The graph read's field names (lib/api getGraph), which the hub reads.
      concept_name: n.name,
      week_delta: n.id === THREAD_CONCEPT_ID ? after - THREAD_START_MASTERY : 0,
    }));
  return conceptsForCourse(nodes, SAMPLE_GRAPH.edges, THREAD_COURSE_ID, SATURDAY);
}

/** The band's props: "Ready for Exam 2", its concepts, the figure and trend. */
export function examReadiness(store: number) {
  const band = readinessBand(courseConcepts(store), OUTLINE, EXAM_2, THREAD_COURSE_CODE, SATURDAY);
  return { ...band, ready: readiness(band.concepts) };
}
