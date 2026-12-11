/**
 * A study guide for the landing's GuideStrip (components/landing-v5/kit):
 * MA 242's second exam, in the study-guide contract's own shape (lib/
 * studyGuide/types), so the app's real reader pieces (the chips, "How this
 * guide spends its space", the takeaways) render it as they render a guide
 * from the server. Nothing here is fetched or written.
 *
 * It sits on the sample semester (./sampleCourse), with Eigenvalues, the
 * thread concept (./thread), at the tier the graph opens with; its space is
 * shared by tier, as the app's planner shares it (./planWeights), so the
 * weakest concept gets the most room. A guide records mastery as it was when it was written and is not
 * rewritten by a later quiz, so the strip never follows the thread store.
 * Its sources are whole documents and the student's quiz history, as the
 * guide's sources are. Ideas taken from the week body's guide
 * (lib/landing/bodies/week/guide), which stays its own.
 */
import { tierFor } from '@/lib/graph/nodeStyle';
import { weighed } from './planWeights';
import type { GuideDetail, Section, Source } from '@/lib/studyGuide/types';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_COURSE_ID, THREAD_START_MASTERY } from './thread';

/** The day the strip's guide is read (its countdown counts from here), and
 *  the exam three days later. */
export const GUIDE_READ_ON = new Date(2026, 9, 17, 10, 0, 0);
const EXAM_DAY_ISO = '2026-10-20';

const LECTURE_14 = 'document:ma242-lecture-14';
const LECTURE_15 = 'document:ma242-lecture-15';
const QUIZZES = 'quiz-history';

const SOURCES: Source[] = [
  { id: LECTURE_14, name: 'Lecture 14 slides', kind: 'PDF' },
  { id: LECTURE_15, name: 'Lecture 15 slides', kind: 'PPTX' },
  { id: QUIZZES, name: 'Your quiz history', kind: 'Sapling' },
];

const section = (id: string, title: string, concept: string, tier: Section['tier'], weight: number, oneLine: string): Section => ({
  id, title, concept, tier, weight, one_line: oneLine, status: 'written', items: [],
});

/** The weights typed here are placeholders: `weighed` works them out from
 *  the tiers, as the app's planner does (./planWeights). */
const SECTIONS: Section[] = weighed([
  section('eigenvalues', 'Eigenvalues: the directions a matrix only stretches', THREAD_CONCEPT, tierFor(THREAD_START_MASTERY), 38, 'Av = λv: A only scales v, by λ.'),
  section('diagonalization', 'Diagonalization', 'Diagonalization', 'unexplored', 26, 'With n independent eigenvectors, A = PDP⁻¹.'),
  section('determinants', 'Determinants, the tool you need first', 'Determinants', 'learning', 22, 'A matrix is invertible exactly when its determinant is not zero.'),
  section('vector-spaces', 'Vector spaces', 'Vector spaces', 'mastered', 14, 'A set closed under addition and scaling, with a basis that spans it.'),
]);

const TITLE = 'Exam 2: eigenvalues and diagonalization';

/** The guide, as the reader receives it. */
export const STRIP_GUIDE: GuideDetail = {
  id: 'sample-guide-ma242-exam-2',
  title: TITLE,
  course_id: THREAD_COURSE_ID,
  course_name: 'Linear Algebra',
  course_code: THREAD_COURSE_CODE,
  semester: null,
  scope_kind: 'exam',
  scope_label: 'Exam 2',
  goal: 'exam_prep',
  depth: 'standard',
  status: 'ready',
  generated_at: GUIDE_READ_ON.toISOString(),
  created_at: GUIDE_READ_ON.toISOString(),
  saved_at: null,
  new_materials: 0,
  bars: SECTIONS.map(({ title, tier, weight }) => ({ title, tier, weight, read: false })),
  counts: { sections: SECTIONS.length, blocks: 4, practice: 2, minutes: 35 },
  content: {
    title: TITLE,
    deck: 'What the exam covers, with the most room for what you have not got yet.',
    takeaways: [
      'An eigenvalue is a number: how far A stretches its eigenvector.',
      'Find them by solving det(A − λI) = 0.',
      'Enough independent eigenvectors make A diagonal in their basis.',
    ],
    sections: SECTIONS,
    sources: SOURCES,
    scope_label: 'Exam 2',
  },
  scope_id: 'sample-ma242-exam-2',
  due_date: EXAM_DAY_ISO,
  use_history: true,
  read_sections: [],
  answers: {},
  feedback: null,
  mastery: Object.fromEntries(SECTIONS.map((s) => [s.concept ?? s.title, s.tier])),
};
