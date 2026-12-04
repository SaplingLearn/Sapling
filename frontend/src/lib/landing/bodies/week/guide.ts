/**
 * Saturday's study guide: a sample guide for MA 242's second exam, in the
 * study-guide contract's own shape (lib/studyGuide/types), so the app's real
 * reader pieces (GuideHeader, Takeaways, SectionView) render it as they
 * render a guide from the server. Nothing here is fetched or written.
 *
 * It sits on the sample semester (lib/landing/sampleCourse): the same course,
 * the same concepts and the tiers the graph draws them in when the page
 * opens, so the guide spends its most room on Eigenvalues, the thread
 * concept the graph shows struggling. It is written on Saturday, after
 * Thursday's quiz, so `guideFor` gives Eigenvalues the tier that quiz left
 * it in (./outcome). The exam is the Tuesday after the week the page tells
 * (./week), three days after the Saturday it is read.
 */
import type { MasteryTier } from '@/lib/graph/nodeStyle';
import type { GuideDetail, Section, Source } from '@/lib/studyGuide/types';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '../../thread';
import { EXAM_DAY_ISO, SATURDAY } from './week';

const LECTURE_14 = 'document:ma242-lecture-14';
const LECTURE_15 = 'document:ma242-lecture-15';
const QUIZZES = 'quiz-history';

const SOURCES: Source[] = [
  { id: LECTURE_14, name: 'Lecture 14 slides', kind: 'PDF' },
  { id: LECTURE_15, name: 'Lecture 15 slides', kind: 'PPTX' },
  { id: QUIZZES, name: 'Your quiz history', kind: 'Sapling' },
];

const EIGENVALUES: Section = {
  id: 'eigenvalues',
  title: 'Eigenvalues: the directions a matrix only stretches',
  concept: 'Eigenvalues',
  tier: 'struggling',
  weight: 38,
  one_line: 'Av = λv: A only scales v, by λ.',
  status: 'written',
  items: [
    {
      type: 'prose',
      id: 'eigen-idea',
      summary: 'An eigenvector keeps its direction under A; its eigenvalue is how far it is stretched.',
      paragraphs: [
        {
          text: 'An **eigenvector** of a square matrix $A$ is a non-zero vector $v$ that $A$ only scales: $Av = \\lambda v$. The scale factor $\\lambda$ is its **eigenvalue**. Every other vector is turned somewhere new.',
          citations: [LECTURE_14],
        },
        {
          text: 'On your last two quizzes you read $\\lambda$ as a vector. It is a number: how far $A$ stretches $v$, and, when it is negative, that it flips it.',
          citations: [QUIZZES],
        },
      ],
    },
    {
      type: 'formula',
      id: 'eigen-characteristic',
      name: 'The characteristic equation',
      latex: '\\det(A - \\lambda I) = 0',
      spoken: 'The determinant of A minus lambda times the identity equals zero.',
      source_id: LECTURE_14,
    },
    {
      type: 'worked_example',
      id: 'eigen-example',
      title: 'Eigenvalues of a 2 × 2 matrix',
      problem: 'Find the eigenvalues of A = [[2, 1], [1, 2]].',
      steps: [
        { title: 'Subtract λ on the diagonal', math: 'A − λI = [[2 − λ, 1], [1, 2 − λ]]', why: 'Eigenvalues are where this matrix stops being invertible.' },
        { title: 'Take the determinant', math: '(2 − λ)² − 1 = 0', why: 'A 2 × 2 determinant is ad − bc.' },
        { title: 'Solve', math: 'λ = 1 or λ = 3', why: 'They add to the trace (4) and multiply to the determinant (3).' },
      ],
      source_id: LECTURE_14,
    },
  ],
};

const DETERMINANTS: Section = {
  id: 'determinants',
  title: 'Determinants, the tool you need first',
  concept: 'Determinants',
  tier: 'learning',
  weight: 22,
  one_line: 'A matrix is invertible exactly when its determinant is not zero.',
  status: 'written',
  items: [
    {
      type: 'prose',
      id: 'det-idea',
      summary: 'det(A) is the factor A scales area or volume by; zero means A squashes space flat.',
      paragraphs: [
        {
          text: 'The **determinant** is the factor $A$ scales areas by. When it is zero, $A$ squashes the plane onto a line, and some non-zero vector goes to zero.',
          citations: [LECTURE_14],
        },
      ],
    },
  ],
};

const DIAGONALIZATION: Section = {
  id: 'diagonalization',
  title: 'Diagonalization',
  concept: 'Diagonalization',
  tier: 'unexplored',
  weight: 26,
  one_line: 'With n independent eigenvectors, A = PDP⁻¹.',
  status: 'written',
  items: [
    {
      type: 'prose',
      id: 'diag-idea',
      summary: 'Change to the eigenvector basis and A becomes a diagonal matrix of its eigenvalues.',
      paragraphs: [
        {
          text: 'If $A$ has $n$ independent eigenvectors, put them in the columns of $P$ and the eigenvalues on the diagonal of $D$: then $A = PDP^{-1}$.',
          citations: [LECTURE_15],
        },
      ],
    },
  ],
};

const VECTOR_SPACES: Section = {
  id: 'vector-spaces',
  title: 'Vector spaces',
  concept: 'Vector spaces',
  tier: 'mastered',
  weight: 14,
  one_line: 'A set closed under addition and scaling, with a basis that spans it.',
  status: 'written',
  items: [
    {
      type: 'prose',
      id: 'spaces-idea',
      summary: null,
      paragraphs: [{ text: 'A **vector space** is closed under addition and scalar multiplication.', citations: [LECTURE_14] }],
    },
  ],
};

const SECTIONS = [EIGENVALUES, DETERMINANTS, DIAGONALIZATION, VECTOR_SPACES];

/** The guide, as the reader receives it. */
export const WEEK_GUIDE: GuideDetail = {
  id: 'sample-guide-ma242-exam-2',
  title: 'Exam 2: eigenvalues and diagonalization',
  course_id: THREAD_COURSE_ID,
  course_name: 'Linear Algebra',
  course_code: THREAD_COURSE_CODE,
  semester: null,
  scope_kind: 'exam',
  scope_label: 'Exam 2',
  goal: 'exam_prep',
  depth: 'standard',
  status: 'ready',
  generated_at: SATURDAY.toISOString(),
  created_at: SATURDAY.toISOString(),
  saved_at: null,
  new_materials: 0,
  bars: SECTIONS.map(({ title, tier, weight }) => ({ title, tier, weight })),
  counts: { sections: SECTIONS.length, blocks: 2, practice: 1, minutes: 35 },
  content: {
    title: 'Exam 2: eigenvalues and diagonalization',
    deck: 'What Tuesday’s exam covers, with the most room for what you have not got yet.',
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
  mastery: { Eigenvalues: 'struggling', Determinants: 'learning', Diagonalization: 'unexplored', 'Vector spaces': 'mastered' },
};

const written = new Map<MasteryTier, GuideDetail>([[EIGENVALUES.tier, WEEK_GUIDE]]);

/** The guide with the thread concept (Eigenvalues) in `tier`: its section,
 *  its bar in "how this guide spends its space" and its mastery entry. The
 *  room each section gets is the guide's own and does not move. */
export function guideFor(tier: MasteryTier): GuideDetail {
  const known = written.get(tier);
  if (known) return known;
  const sections = SECTIONS.map((s) => (s.concept === THREAD_CONCEPT ? { ...s, tier } : s));
  const guide: GuideDetail = {
    ...WEEK_GUIDE,
    bars: sections.map(({ title, tier: t, weight }) => ({ title, tier: t, weight })),
    content: { ...WEEK_GUIDE.content, sections },
    mastery: { ...WEEK_GUIDE.mastery, [THREAD_CONCEPT]: tier },
  };
  written.set(tier, guide);
  return guide;
}
