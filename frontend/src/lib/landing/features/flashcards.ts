/**
 * The sample student's flashcards for the landing page's Flashcards card
 * (components/landing-v5/bodies/stage/features/art/flashcards): MA 242 on
 * the sample semester (../sampleCourse), the Saturday before Exam 2 (the
 * day the stage's study guide is read, ../guide), in the shapes the app's
 * Flashcards page loads (cards, saved sets, exams, the course's concepts),
 * so its own home and review render them. Nothing here is fetched or
 * written.
 *
 * Four cards are due, the ones the recording reviews, in the order the
 * server would hand them over: the weak concept (Eigenvalues) and the two
 * either side of it. The rest of the deck is scheduled for later.
 */
import type { Card } from '@/components/flashcards/home/flashcardsModel';
import type { Concept, Status } from '@/components/study/studyModel';
import type { EnrolledCourse } from '@/lib/api';
import type { FlashcardSet } from '@/lib/flashcardSetsApi';
import { GUIDE_READ_ON } from '@/lib/landing/guide';
import { THREAD_COURSE_CODE, THREAD_COURSE_COLOR, THREAD_COURSE_ID } from '@/lib/landing/thread';

/** The day the deck is studied: the Saturday before Exam 2. */
export const FLASHCARDS_TODAY = GUIDE_READ_ON;

export const FLASHCARDS_COURSE_ID = THREAD_COURSE_ID;
export const FLASHCARDS_COURSE_LABEL = THREAD_COURSE_CODE;
/** The course's colour: the review card's accent. */
export const FLASHCARDS_ACCENT = THREAD_COURSE_COLOR;

export const FLASHCARDS_COURSE: EnrolledCourse = {
  enrollment_id: 'sample-enrollment-ma242',
  course_id: THREAD_COURSE_ID,
  course_code: THREAD_COURSE_CODE,
  course_name: 'Linear Algebra',
  school: 'Sample University',
  department: 'Mathematics',
  color: THREAD_COURSE_COLOR,
  nickname: null,
  node_count: 7,
  enrolled_at: '2026-09-02T12:00:00.000Z',
  term: 'Fall 2026',
};

const EXAM_ID = 'sample-ma242-exam-2';

export const FLASHCARDS_EXAMS = [{ id: EXAM_ID, title: 'Exam 2', iso: '2026-10-20' }];

/** A concept of the course map, at the sample semester's mastery. */
const concept = (name: string, mastery: number, group: string, step: number): Concept => ({
  id: `${THREAD_COURSE_ID}:${name}`,
  name,
  st: statusOf(mastery),
  m: Math.round(mastery * 100),
  lastStudied: null,
  pre: [],
  post: [],
  step,
  group,
  gap: '',
  weekDelta: 0,
});

/** The study hub's status for a mastery (the graph's tiers). */
function statusOf(mastery: number): Status {
  if (mastery >= 0.95) return 'mastered';
  if (mastery >= 0.3) return 'progress';
  if (mastery > 0) return 'review';
  return 'new';
}

const BASICS = 'Vectors and matrices';
const EXAM_2 = 'Determinants and eigenvalues';

export const FLASHCARDS_CONCEPTS: Concept[] = [
  concept('Vectors', 0.99, BASICS, 0),
  concept('Matrices', 0.97, BASICS, 1),
  concept('Vector spaces', 0.95, BASICS, 1),
  concept('Orthogonality', 0.5, BASICS, 2),
  concept('Determinants', 0.6, EXAM_2, 2),
  concept('Eigenvalues', 0.26, EXAM_2, 3),
  concept('Diagonalization', 0, EXAM_2, 4),
];

/** Due this morning, and due next week. */
const DUE = '2026-10-17T08:00:00.000Z';
const LATER = '2026-10-24T08:00:00.000Z';

const card = (id: string, topic: string, front: string, back: string, due = LATER): Card => ({
  id: `sample-card-${id}`,
  course_id: THREAD_COURSE_ID,
  topic,
  front,
  back,
  due_at: due,
});

/** The four due cards, in review order, then the rest of the deck. */
export const FLASHCARDS_CARDS: Card[] = [
  card('eig-equation', 'Eigenvalues', 'Which equation gives the eigenvalues of $A$?', '$\\det(A - \\lambda I) = 0$', DUE),
  card('det-triangular', 'Determinants', 'What is the determinant of a triangular matrix?', 'The product of the entries on its diagonal.', DUE),
  card('eig-product', 'Eigenvalues', 'A $3 \\times 3$ matrix has eigenvalues $2$, $2$ and $5$. What is $\\det A$?', '$20$, the product of its eigenvalues.', DUE),
  card('diag-when', 'Diagonalization', 'When can an $n \\times n$ matrix be diagonalized?', 'When it has $n$ linearly independent eigenvectors: then $A = PDP^{-1}$.', DUE),
  card('eig-meaning', 'Eigenvalues', 'If $Av = \\lambda v$, what does $\\lambda$ say about $v$?', 'How far $A$ stretches $v$; its direction stays.'),
  card('eig-trace', 'Eigenvalues', 'What do the eigenvalues of $A$ add up to?', 'Its trace.'),
  card('det-product', 'Determinants', 'What is $\\det(AB)$?', '$\\det A \\cdot \\det B$'),
  card('det-invertible', 'Determinants', 'When is $A$ invertible?', 'Exactly when $\\det A \\neq 0$.'),
  card('det-swap', 'Determinants', 'What does swapping two rows do to the determinant?', 'It changes its sign.'),
  card('diag-pdp', 'Diagonalization', 'In $A = PDP^{-1}$, what are the columns of $P$?', 'Eigenvectors of $A$.'),
  card('vs-basis', 'Vector spaces', 'What is a basis?', 'A linearly independent set that spans the space.'),
  card('vs-dimension', 'Vector spaces', 'What is the dimension of a space?', 'The number of vectors in any basis.'),
  card('orth-dot', 'Orthogonality', 'When are $u$ and $v$ orthogonal?', 'When $u \\cdot v = 0$.'),
  card('orth-proj', 'Orthogonality', 'What is the projection of $y$ onto $u$?', '$\\frac{y \\cdot u}{u \\cdot u}\\, u$'),
  card('mat-inverse', 'Matrices', 'What is $(AB)^{-1}$?', '$B^{-1}A^{-1}$'),
  card('mat-transpose', 'Matrices', 'What is $(AB)^T$?', '$B^T A^T$'),
  card('vec-span', 'Vectors', 'What is the span of a set of vectors?', 'Every linear combination of them.'),
  card('vec-independent', 'Vectors', 'When are vectors linearly independent?', 'When only the zero combination gives the zero vector.'),
];

/** The one saved set: the student's, for Exam 2. */
export const FLASHCARDS_SETS: FlashcardSet[] = [
  {
    id: 'sample-set-exam-2',
    name: 'Exam 2 cram',
    course_id: THREAD_COURSE_ID,
    concepts: ['Determinants', 'Eigenvalues', 'Diagonalization'],
    options: { only_due: false, shuffle: true },
    exam_id: EXAM_ID,
    created_at: '2026-10-12T18:00:00.000Z',
    updated_at: '2026-10-12T18:00:00.000Z',
  },
];

/** How the recorded student rates each due card, by id: the two they know,
 *  the product they half remember, and the one they have not learnt yet. */
export const FLASHCARDS_RATINGS = ['easy', 'easy', 'hard', 'forgot'] as const;
