/**
 * The flashcards pane's deck: five MA 242 cards in the app's own card shape
 * (flashcards/home/flashcardsModel Card), on what the stage's guide and
 * tutor teach (the takeaways, the diagonal case, the determinant test), so
 * the page says one thing about Eigenvalues wherever it says it. Maths is
 * written as the app's cards render it (MarkdownChat: $…$).
 *
 * Nothing is scheduled: the pane hands the real review a store that keeps
 * nothing (components/landing-v5/bodies/stage/slots/more/a/CardsPane).
 */
import type { Card } from '@/components/flashcards/home/flashcardsModel';
import { THREAD_CONCEPT, THREAD_COURSE_ID } from '@/lib/landing/thread';

const card = (id: string, topic: string, front: string, back: string): Card => ({
  id: `sample-card-${id}`,
  course_id: THREAD_COURSE_ID,
  topic,
  front,
  back,
});

export const SAMPLE_DECK: readonly Card[] = [
  card('eigenvalue', THREAD_CONCEPT, 'What is an eigenvalue?', 'A number $\\lambda$ with $Av = \\lambda v$ for some nonzero $v$: how far $A$ stretches $v$.'),
  card('find', THREAD_CONCEPT, 'How do you find a matrix’s eigenvalues?', 'Solve $\\det(A - \\lambda I) = 0$ for $\\lambda$.'),
  card('diagonal', THREAD_CONCEPT, 'What are the eigenvalues of a diagonal matrix?', 'Its diagonal entries: $\\begin{pmatrix} 2 & 0 \\\\ 0 & 3 \\end{pmatrix}$ has $2$ and $3$.'),
  card('invertible', 'Determinants', 'When is a matrix invertible?', 'Exactly when its determinant is not zero.'),
  card('diagonalize', 'Diagonalization', 'When is a matrix diagonalizable?', 'When it has $n$ independent eigenvectors: then $A = PDP^{-1}$, with them as the columns of $P$.'),
];

export const CARDS_SUMMARY =
  'A review of five MA 242 flashcards, three on Eigenvalues: flip a card to see its answer, then rate it forgot, hard or easy. This sample deck saves nothing.';
