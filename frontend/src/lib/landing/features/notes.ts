/**
 * The Notes card's sample note (landing-v5 features/art/notes): the Lecture
 * 14 note on eigenvalues in MA 242, the week before Exam 2, as the
 * Notetaker's panes draw it. The concepts Sapling links are the sample
 * semester's own (sampleCourse), each at the tier the knowledge map gives it;
 * Null space is new to the map, so it comes in unexplored. Fixture data,
 * never a real account.
 */
import type { Concept, Course, Mastery, Note } from '@/components/notetaker/NotetakerPanes';
import { SAMPLE_GRAPH } from '../sampleCourse';
import { THREAD_COURSE_CODE, THREAD_COURSE_COLOR, THREAD_COURSE_ID } from '../thread';

const COURSE_ID = THREAD_COURSE_ID;

export const NOTE_COURSE: Course = {
  id: COURSE_ID,
  name: 'Linear Algebra',
  code: THREAD_COURSE_CODE,
  color: THREAD_COURSE_COLOR,
};

/** What the student types, as it is typed: a word and the space after it. */
export const NOTE_BODY =
  'An eigenvector v of A only gets scaled: Av = λv. The factor λ is its eigenvalue.\n\n' +
  'To find λ, solve det(A − λI) = 0, the characteristic equation.\n' +
  'The eigenvectors for each λ are the null space of A − λI.\n\n' +
  'Example: A = [2 1; 1 2] gives λ = 1 and λ = 3.';

export const NOTE_WORDS: readonly string[] = NOTE_BODY.match(/\S+\s*/g) ?? [];

/** The note before a word of it is written. */
export const NOTE_START: Note = {
  id: 'sample-note-lecture-14',
  title: 'Lecture 14: Eigenvalues',
  body: '',
  courseId: COURSE_ID,
  updatedAt: new Date(0),
  tags: ['Lecture 14', 'Exam 2'],
  linkedConcepts: [],
  lastSummary: null,
};

/** A concept's tier on the sample map; unexplored when it is not on it. */
function tierOf(name: string): Mastery {
  const node = SAMPLE_GRAPH.nodes.find((n) => n.course_id === COURSE_ID && n.name === name);
  const tier = node?.mastery_tier;
  return tier === 'mastered' || tier === 'learning' || tier === 'struggling' ? tier : 'unexplored';
}

const concept = (name: string): Concept => ({
  id: `${COURSE_ID}:${name}`,
  name,
  course: THREAD_COURSE_CODE,
  courseId: COURSE_ID,
  mastery: tierOf(name),
});

/** What "Extract concepts" links, in the order they arrive. */
export const NOTE_CONCEPTS: readonly Concept[] = [concept('Eigenvalues'), concept('Determinants'), concept('Null space')];

/** What "Summarize note" writes. */
export const NOTE_SUMMARY =
  'An eigenvalue λ is the factor A scales its eigenvector by. Find each λ from det(A − λI) = 0, then its eigenvectors as the null space of A − λI. For [2 1; 1 2], λ is 1 and 3.';
