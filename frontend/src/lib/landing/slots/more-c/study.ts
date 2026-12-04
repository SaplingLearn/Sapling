/**
 * The flashcard and note crops of the 'more' slot's variant C, on the
 * thread concept (Eigenvalues in MA 242, lib/landing/thread): a review deck
 * part-way through, in the flashcards' own Card shape
 * (flashcards/home/flashcardsModel), and the concepts a lecture note is
 * linked to, in the notetaker's (notetaker/LinkedConceptsCard). Nothing is
 * fetched or written.
 *
 * The note's Eigenvalues sits where Grow left it (lib/landing/bodies/stage/
 * story `growTarget`: the recording's tier, or the visitor's own), so the
 * page never disagrees with itself; its other concepts are the sample
 * graph's (lib/landing/sampleCourse).
 */
import type { Card } from '@/components/flashcards/home/flashcardsModel';
import type { Ratings } from '@/components/flashcards/review/reviewModel';
import type { LinkedConcept } from '@/components/notetaker/LinkedConceptsCard';
import { tierFor } from '@/lib/graph/nodeStyle';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_COURSE_COLOR, THREAD_COURSE_ID } from '@/lib/landing/thread';

const card = (id: string, front: string, back: string): Card => ({
  id,
  course_id: THREAD_COURSE_ID,
  topic: THREAD_CONCEPT,
  front,
  back,
});

/** Eight cards on Eigenvalues, as the generator writes them from the
 *  course's lecture files. */
export const DECK: Card[] = [
  card('ev-1', 'What equation defines an eigenvector v of A?', 'Av = λv, with v not the zero vector.'),
  card('ev-2', 'How do you find the eigenvalues of A?', 'Solve det(A − λI) = 0 for λ.'),
  card('ev-3', 'What makes λ an eigenvalue of A?', 'Some nonzero vector v has Av = λv: A only stretches v, by λ.'),
  card('ev-4', 'What is the eigenspace of λ?', 'Every solution of (A − λI)v = 0: the eigenvectors of λ, and zero.'),
  card('ev-5', 'Can 0 be an eigenvalue?', 'Yes, exactly when A is not invertible.'),
  card('ev-6', 'What are the eigenvalues of a triangular matrix?', 'The entries on its diagonal.'),
  card('ev-7', 'When can A be diagonalized?', 'When it has n independent eigenvectors.'),
  card('ev-8', 'What does the characteristic polynomial’s degree tell you?', 'At most n eigenvalues for an n × n matrix.'),
];

/** The card on screen: the third, the first two already rated. */
export const DECK_AT = 2;
export const DECK_RATINGS: Ratings = { 'ev-1': 'easy', 'ev-2': 'hard' };

/** The deck's accent: MA 242's colour, as the review takes its course's. */
export const DECK_ACCENT = THREAD_COURSE_COLOR;

/** The concepts a lecture note on Eigenvalues is linked to, Eigenvalues
 *  where Grow left it (`store`: the thread store's mastery). */
export function noteConcepts(store: number): LinkedConcept[] {
  return [
    { id: `${THREAD_COURSE_ID}:${THREAD_CONCEPT}`, name: THREAD_CONCEPT, course: THREAD_COURSE_CODE, mastery: tierFor(growTarget(store)) },
    { id: `${THREAD_COURSE_ID}:Determinants`, name: 'Determinants', course: THREAD_COURSE_CODE, mastery: 'learning' },
    { id: `${THREAD_COURSE_ID}:Diagonalization`, name: 'Diagonalization', course: THREAD_COURSE_CODE, mastery: 'unexplored' },
  ];
}
