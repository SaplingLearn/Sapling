/**
 * The tools tour's flashcards (slot `more`, variant b): a sample MA 242 deck
 * for the week of Exam 2, in the review's own card shape (flashcards/home
 * flashcardsModel Card), opened partway through a session (two cards already
 * rated), and a store that keeps nothing: a rating on the landing page is
 * never saved anywhere. Every answer is checked linear algebra.
 */
import type { Card } from '@/components/flashcards/home/flashcardsModel';
import type { ReviewStore } from '@/components/flashcards/review/Review';
import type { ReviewProgress } from '@/components/flashcards/review/reviewSession';
import { THREAD_COURSE_COLOR, THREAD_COURSE_ID } from '@/lib/landing/thread';

const card = (id: string, topic: string, front: string, back: string): Card => ({
  id,
  course_id: THREAD_COURSE_ID,
  topic,
  front,
  back,
});

export const TOUR_DECK: Card[] = [
  card('fc-1', 'Eigenvalues', 'What makes λ an eigenvalue of A?', 'Some nonzero vector v has Av = λv.'),
  card('fc-2', 'Eigenvalues', 'How do you find the eigenvalues of A?', 'Solve the characteristic equation det(A − λI) = 0.'),
  card('fc-3', 'Eigenvalues', 'What are the eigenvalues of a triangular matrix?', 'The entries on its diagonal.'),
  card('fc-4', 'Eigenvalues', 'Once you have λ, how do you find its eigenvectors?', 'Solve (A − λI)v = 0. Its nonzero solutions are the eigenvectors.'),
  card('fc-5', 'Diagonalization', 'When can an n × n matrix be diagonalized?', 'When it has n linearly independent eigenvectors.'),
  card('fc-6', 'Eigenvalues', 'What do the eigenvalues of A add up to?', 'The trace of A, the sum of its diagonal.'),
  card('fc-7', 'Eigenvalues', 'What do the eigenvalues of A multiply to?', 'det(A).'),
  card('fc-8', 'Determinants', 'What does det(A) = 0 tell you about A?', 'A is not invertible, and 0 is one of its eigenvalues.'),
];

/** Where the review opens: card 3 of 8, the first two rated. */
export const TOUR_REVIEW_START: ReviewProgress = {
  idx: 2,
  ratings: { 'fc-1': 'easy', 'fc-2': 'hard' },
  round: null,
  done: false,
};

/** The card's accent: MA 242's colour, as the graph draws it. */
export const TOUR_DECK_ACCENT = THREAD_COURSE_COLOR;

/** Ratings and deletes go nowhere: a sample deck keeps nothing. */
export const KEEP_NOTHING: ReviewStore = {
  rate: async () => undefined,
  remove: async () => undefined,
};
