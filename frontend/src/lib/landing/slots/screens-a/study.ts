/**
 * The Study hub page of the app tour (stage slot "screens", variant a): what
 * the hub loads for the sample student, in the shapes its own loaders return
 * (components/study/useStudyData: the term's graph as the graph API sends
 * it, flashcards, dated work, the course outline from the topic checklist),
 * so the hub's own view (components/study/useHubView) derives every number
 * on the page: the exam tabs, "Ready for Exam 2", Up Next, the roadmap.
 * Nothing here is fetched.
 *
 * MA 242 is the course; its outline links Exam 1 to the early concepts,
 * Exam 2 to the four the stage's study guide covers (lib/landing/guide:
 * Eigenvalues, Diagonalization, Determinants, Vector spaces) and the final
 * to all of them. Eigenvalues is where the page's thread store has it (a
 * quiz submitted above moves it here too, and its week's change with it).
 */
import type { ChecklistTopic } from '@/lib/topicChecklistApi';
import type { FlashcardRow } from '@/components/study/hubModel';
import type { StudyGraph } from '@/components/study/useStudyData';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_START_MASTERY, withThreadMastery } from '@/lib/landing/thread';
import { MA242 } from '@/lib/landing/slots/more-a/semester';
import { EXAM_1_ID, EXAM_2_ID, FINAL_ID } from './calendar';

export const HUB_COURSE = MA242;

/** When the sample student last studied Eigenvalues: the stage's Saturday,
 *  late morning, in the reader's own day (no zone: the app compares days
 *  locally). */
export const STUDIED_AT = '2026-10-17T11:00:00';

/** The term's graph as the graph API sends it (concept_name, not name), with
 *  Eigenvalues at `store`, studied on the stage's Saturday (STUDIED_AT). */
export function hubGraph(store: number): StudyGraph {
  const nodes = withThreadMastery(SAMPLE_GRAPH.nodes, store).map((n) => ({
    ...n,
    concept_name: n.name,
    ...(n.id === THREAD_CONCEPT_ID ? { last_studied_at: STUDIED_AT, week_delta: store - THREAD_START_MASTERY } : {}),
  }));
  return { nodes, edges: [...SAMPLE_GRAPH.edges] };
}

const EXAM_2_CONCEPTS = ['Eigenvalues', 'Diagonalization', 'Determinants', 'Vector spaces'];
const EXAM_1_CONCEPTS = ['Vectors', 'Matrices', 'Vector spaces'];
const ALL = ['Vectors', 'Matrices', 'Vector spaces', 'Determinants', 'Orthogonality', 'Eigenvalues', 'Diagonalization'];

function topic(name: string): ChecklistTopic {
  const exams = [
    EXAM_1_CONCEPTS.includes(name) ? EXAM_1_ID : null,
    EXAM_2_CONCEPTS.includes(name) ? EXAM_2_ID : null,
    FINAL_ID,
  ].filter((x): x is string => x !== null);
  return {
    id: `ma242-topic-${name}`,
    name,
    description: '',
    importance: 1,
    parent_id: null,
    prerequisite_ids: [],
    prerequisite_gaps: [],
    status: 'in_progress',
    checked: false,
    mastery_score: null,
    last_studied_at: null,
    review_reasons: [],
    priority: 'normal',
    assessments: [],
    assessment_ids: exams,
    sources: [],
    node_id: `${HUB_COURSE.course_id}:${name}`,
  };
}

/** MA 242's outline, each topic linked to the exams it is on. */
export const HUB_OUTLINE: ChecklistTopic[] = ALL.map(topic);

/** The student's MA 242 cards: the Eigenvalues deck the page shows elsewhere
 *  (eight cards) and a few on Determinants. */
export const HUB_CARDS: FlashcardRow[] = [
  ...Array.from({ length: 8 }, (_, i) => ({ id: `ev-${i + 1}`, topic: 'Eigenvalues', course_id: HUB_COURSE.course_id })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: `det-${i + 1}`, topic: 'Determinants', course_id: HUB_COURSE.course_id })),
];
