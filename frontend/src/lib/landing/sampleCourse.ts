/**
 * One made-up student's semester, for the landing page's live demos: the
 * knowledge graph draws these three courses (with the app's own graph
 * component), and the tutor and the quiz are set inside them. Fixture data,
 * never a real account.
 */
import { paletteFor, type GraphEdge, type GraphNode } from '@/lib/data';

interface SampleCourse {
  id: string;
  code: string;
  title: string;
  /** In syllabus order: a concept, how well it is known (0..1), and the
   *  concepts it builds on. Later topics are mostly less known. */
  concepts: [name: string, mastery: number, ...prerequisites: string[]][];
}

const COURSES: SampleCourse[] = [
  {
    id: 'sample-cs112', code: 'CS 112', title: 'Data Structures',
    concepts: [
      ['Big-O', 0.92],
      ['Arrays', 0.9, 'Big-O'],
      ['Linked lists', 0.82, 'Arrays'],
      ['Recursion', 0.66, 'Big-O'],
      ['Sorting', 0.58, 'Arrays', 'Recursion'],
      ['Hashing', 0.47, 'Linked lists'],
      ['Binary trees', 0.44, 'Recursion', 'Linked lists'],
      ['AVL rotations', 0.24, 'Binary trees'],
      ['Graphs', 0, 'Binary trees'],
    ],
  },
  {
    id: 'sample-ma242', code: 'MA 242', title: 'Linear Algebra',
    concepts: [
      ['Vectors', 0.95],
      ['Matrices', 0.86, 'Vectors'],
      ['Vector spaces', 0.78, 'Vectors'],
      ['Determinants', 0.6, 'Matrices'],
      ['Orthogonality', 0.5, 'Vector spaces'],
      ['Eigenvalues', 0.31, 'Determinants', 'Vector spaces'],
      ['Diagonalization', 0, 'Eigenvalues'],
    ],
  },
  {
    id: 'sample-stat101', code: 'STAT 101', title: 'Statistics',
    concepts: [
      ['Probability', 0.88],
      ['Random variables', 0.7, 'Probability'],
      ['Normal distribution', 0.52, 'Random variables'],
      ['Sampling', 0.36, 'Normal distribution'],
      ['Confidence intervals', 0.15, 'Sampling'],
      ['Hypothesis testing', 0, 'Sampling'],
    ],
  },
];

/** The app's own thresholds (the graph preview's, and the backend's). */
function tierFor(score: number): GraphNode['mastery_tier'] {
  if (score <= 0) return 'unexplored';
  if (score >= 0.75) return 'mastered';
  if (score >= 0.4) return 'learning';
  return 'struggling';
}

function build(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const course of COURSES) {
    const color = paletteFor(course.id);
    const rootId = `subject_root__${course.id}`;
    const idOf = (name: string) => `${course.id}:${name}`;
    nodes.push({
      id: rootId, name: `${course.code} - ${course.title}`, subject: course.title, color,
      is_subject_root: true, mastery_tier: 'learning', mastery_score: 0.5, course_id: course.id,
    });
    for (const [name, mastery, ...prerequisites] of course.concepts) {
      nodes.push({
        id: idOf(name), name, subject: course.title, color,
        mastery_score: mastery, mastery_tier: tierFor(mastery), course_id: course.id,
      });
      // The spoke the backend sends for every concept, as the app receives it.
      edges.push({ source: rootId, target: idOf(name), strength: 0.7, relationship_type: 'related' });
      for (const p of prerequisites) {
        edges.push({ source: idOf(p), target: idOf(name), strength: 0.75, relationship_type: 'prerequisite' });
      }
    }
  }
  return { nodes, edges };
}

export const SAMPLE_GRAPH = build();
export const SAMPLE_COURSE_COUNT = COURSES.length;
export const SAMPLE_CONCEPT_COUNT = COURSES.reduce((n, c) => n + c.concepts.length, 0);

/** The tutor's three ways of teaching (the Tutor screen's own modes and
 *  their names), each with a session on the same concept, as it ran. The
 *  lines are the ones the product's demos have always used. */
export type SampleMode = 'socratic' | 'expository' | 'teachback';

export const SAMPLE_TOPIC = { topic: 'AVL rotations', course: 'CS 112' } as const;

export const SAMPLE_SESSIONS: { id: SampleMode; name: string; turns: { role: 'user' | 'assistant'; text: string }[] }[] = [
  {
    id: 'socratic', name: 'Socratic',
    turns: [
      { role: 'assistant', text: 'Before we touch rotations: what does an AVL tree promise about the heights of a node’s two subtrees?' },
      { role: 'user', text: 'They differ by at most one.' },
      { role: 'assistant', text: 'Right. So when an insert makes them differ by two, what is the cheapest thing the tree could change?' },
      { role: 'user', text: 'Move one node up and one down?' },
      { role: 'assistant', text: 'That is exactly a rotation. You got there without being told.' },
    ],
  },
  {
    id: 'expository', name: 'Expository',
    turns: [
      { role: 'user', text: 'Explain AVL rotations.' },
      { role: 'assistant', text: 'An AVL tree keeps every node’s two subtrees within one level of each other. When an insert breaks that, one of four rotations restores it in constant time.' },
      { role: 'user', text: 'Show me the simplest case.' },
      { role: 'assistant', text: 'Insert 30, 20, 10. Node 30 is now two levels deeper on its left. Rotate right: 20 becomes the root, with 10 and 30 under it. From lecture 7, page 14.' },
    ],
  },
  {
    id: 'teachback', name: 'Teach-back',
    turns: [
      { role: 'assistant', text: 'Explain a left rotation to me as if I have never seen one. I will tell you where it breaks down.' },
      { role: 'user', text: 'The right side gets heavy, so the parent moves down.' },
      { role: 'assistant', text: 'The direction is right. But you skipped the part that matters: which node takes the parent’s place?' },
      { role: 'user', text: 'The right child becomes the root.' },
      { role: 'assistant', text: 'Yes. That was the gap, and now it is closed.' },
    ],
  },
];

/** A short quiz on another: the difficulty steps up after a right answer. */
export const SAMPLE_QUIZ = {
  concept: 'Eigenvalues',
  course: 'MA 242',
  conceptId: 'sample-ma242:Eigenvalues',
  courseColor: paletteFor('sample-ma242'),
  mastery: 0.31,
  tier: 'struggling',
  questions: [
    {
      difficulty: 'Medium',
      text: 'If A v = λ v for some non-zero v, what does λ tell you about what A does to v?',
      options: ['The angle that A rotates v through', 'The factor that A scales v by', 'The determinant of A', 'The rank of A'],
      correct: 1,
      explanation: 'λ is a pure scale factor along v. An eigenvector’s direction is unchanged by A; only its length is.',
    },
    {
      difficulty: 'Hard',
      text: 'Which equation do you solve to find the eigenvalues of a square matrix A?',
      options: ['det(A − λI) = 0', 'A − λI = 0', 'det(A) = λ', 'A v = 0'],
      correct: 0,
      explanation: 'Non-zero solutions of (A − λI)v = 0 exist exactly when A − λI is singular, that is, when its determinant vanishes.',
    },
    {
      difficulty: 'Hard',
      text: 'A 3×3 matrix has eigenvalues 2, 2 and 5. What is det(A)?',
      options: ['9', '20', '4', 'Not determined by the eigenvalues'],
      correct: 1,
      explanation: 'The determinant is the product of the eigenvalues, counted with multiplicity: 2 · 2 · 5 = 20.',
    },
  ],
} as const;
