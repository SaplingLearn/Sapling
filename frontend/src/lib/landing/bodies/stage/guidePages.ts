/**
 * What the stage's Exam 2 guide says inside its sections (./guide), in the
 * study-guide contract's own item shapes (lib/studyGuide/types), so the
 * app's reader draws them as it draws a guide from the server: the
 * section the student is weakest on gets their quiz mistakes, a worked
 * example and a check question; the one they have not started, its key
 * terms; the one they are learning, a check question; the mastered one,
 * its one line (the reader's own).
 *
 * As the section writer (backend agents/study_guide.py) writes them, every
 * block has a written passage in front of it: paragraphs in the second
 * person, a key term marked the first time it appears, inline math in
 * `$...$`, the source chip at the end, and a skim line. The paragraphs sit
 * at the short end of the writer's length (60 to 130 words) so the
 * recording can move through them. Prose draws through the chat's Markdown
 * renderer, which the tutor at Ask already loads; the blocks stay ones the
 * reader draws without it.
 *
 * A check's answer and explanations are filled in here (the server holds
 * them back until the student answers): the landing's recording answers
 * one (components/landing-v5/bodies/stage/ready/reel).
 */
import type { Item } from '@/lib/studyGuide/types';

const LECTURE_14 = 'document:ma242-lecture-14';
const LECTURE_15 = 'document:ma242-lecture-15';
const QUIZZES = 'quiz-history';

/** A written passage, cited to one source. */
const passage = (id: string, source: string, summary: string, ...paragraphs: string[]): Item => ({
  type: 'prose',
  id,
  paragraphs: paragraphs.map((text) => ({ text, citations: [source] })),
  summary,
});

/** The section ids of the guide (./guide's SECTIONS) to their items. */
export const GUIDE_PAGES: Record<string, Item[]> = {
  eigenvalues: [
    passage(
      'eig-what',
      LECTURE_14,
      'An eigenvector keeps its direction under A. Its eigenvalue is the number it is stretched by.',
      String.raw`Most vectors change direction when you multiply them by a matrix. An **eigenvector** of $A$ is a nonzero vector $v$ that keeps its direction: $A$ only stretches it, shrinks it or flips it, so $Av = \lambda v$. The number $\lambda$ is its **eigenvalue**, the factor of that stretch. One is a number and the other a vector, and the exam asks for each by name, so read which one a question wants before you start.`,
    ),
    {
      type: 'mistakes',
      id: 'eig-mistakes',
      title: 'From your quizzes',
      mistakes: [
        {
          title: 'Solving det(A) = 0 instead of det(A − λI) = 0',
          fix: 'Subtract λ down the diagonal first, then take the determinant.',
          evidence_id: QUIZZES,
          evidence: 'Quiz on October 15, question 3',
        },
        {
          title: 'Giving the eigenvector when asked for the eigenvalue',
          fix: 'λ is a number: how far A stretches v. The vector is v.',
          evidence_id: QUIZZES,
          evidence: 'Quiz on October 15, question 5',
        },
      ],
    },
    passage(
      'eig-find',
      LECTURE_14,
      'The eigenvalues are the roots of det(A − λI) = 0.',
      String.raw`To find the eigenvalues, rewrite $Av = \lambda v$ as $(A - \lambda I)v = 0$. A nonzero $v$ solves it only when $A - \lambda I$ is not invertible, which is exactly when $\det(A - \lambda I) = 0$. That equation is the **characteristic equation**, and its roots are the eigenvalues. For a 2×2 matrix it is a quadratic in $\lambda$, so there are at most two eigenvalues. Work through the example one step at a time.`,
    ),
    {
      type: 'worked_example',
      id: 'eig-example',
      title: 'The eigenvalues of a 2×2 matrix',
      problem: 'Find the eigenvalues of A = [2 1; 1 2].',
      steps: [
        { title: 'Subtract λ down the diagonal', math: 'A − λI = [2 − λ  1; 1  2 − λ]', why: 'λ is an eigenvalue exactly when A − λI is not invertible.' },
        { title: 'Take the determinant', math: '(2 − λ)² − 1 = λ² − 4λ + 3', why: 'For a 2×2 matrix, ad − bc.' },
        { title: 'Set it to zero', math: '(λ − 1)(λ − 3) = 0, so λ = 1 or λ = 3', why: 'Each root is an eigenvalue.' },
      ],
      source_id: LECTURE_14,
    },
    passage(
      'eig-read',
      LECTURE_14,
      'Each factor of the characteristic polynomial gives one eigenvalue. Check them against the trace and the determinant.',
      String.raw`When the characteristic polynomial is factored, you can read the eigenvalues straight off it: a factor $(\lambda - c)$ gives the eigenvalue $c$, and a factor $(\lambda + c)$ gives $-c$. Check your answer with two facts. The eigenvalues add up to the trace of $A$ and multiply to its determinant, so in the example $1 + 3 = 4$ and $1 \cdot 3 = 3$.`,
    ),
    {
      type: 'check',
      id: 'eig-check',
      question: 'For a 2×2 matrix A, det(A − λI) = (λ − 2)(λ + 5). What are its eigenvalues?',
      options: [
        { id: 'a', text: '2 and −5' },
        { id: 'b', text: '−2 and 5' },
        { id: 'c', text: '2 and 5' },
        { id: 'd', text: 'Only 2' },
      ],
      correct_id: 'a',
      explain_correct: 'They are the roots of det(A − λI) = 0: λ = 2 and λ = −5.',
      explain_incorrect: 'Set each factor to zero: λ − 2 = 0 and λ + 5 = 0.',
      concept: 'Eigenvalues',
    },
  ],
  diagonalization: [
    passage(
      'diag-what',
      LECTURE_15,
      'A = PDP⁻¹ when A has n independent eigenvectors, and it makes powers of A easy.',
      String.raw`**Diagonalization** writes $A$ as $PDP^{-1}$. The columns of $P$ are eigenvectors of $A$, and $D$ holds their eigenvalues down its diagonal. In that basis $A$ does nothing but stretch each axis, which makes powers easy: $A^k = PD^kP^{-1}$, and $D^k$ only raises each diagonal entry to the $k$th power. An $n \times n$ matrix can be diagonalized exactly when it has $n$ linearly independent eigenvectors.`,
    ),
    {
      type: 'key_terms',
      id: 'diag-terms',
      title: 'Words to know',
      terms: [
        { term: 'Diagonalizable', definition: 'A = PDP⁻¹, with P invertible and D diagonal.' },
        { term: 'Eigenbasis', definition: 'A basis made of eigenvectors of A: the columns of P.' },
        { term: 'D', definition: 'The eigenvalues of A down its diagonal, in the order of P’s columns.' },
      ],
    },
  ],
  determinants: [
    passage(
      'det-what',
      LECTURE_14,
      'The determinant of [a b; c d] is ad − bc. A is invertible exactly when it is not zero.',
      String.raw`The **determinant** of a 2×2 matrix with rows $(a, b)$ and $(c, d)$ is $ad - bc$. It tells you whether the matrix can be undone: $A$ is invertible exactly when $\det A \neq 0$. That is why it comes before eigenvalues, since finding them means asking for which $\lambda$ the determinant of $A - \lambda I$ is zero. Practise the 2×2 formula until you no longer need to think about it.`,
    ),
    {
      type: 'check',
      id: 'det-check',
      question: 'What is the determinant of [3 2; 1 4]?',
      options: [
        { id: 'a', text: '14' },
        { id: 'b', text: '10' },
        { id: 'c', text: '11' },
        { id: 'd', text: '5' },
      ],
      correct_id: 'b',
      explain_correct: 'ad − bc = 3 · 4 − 2 · 1 = 10.',
      explain_incorrect: 'For a 2×2 matrix, multiply down each diagonal, then subtract: ad − bc.',
      concept: 'Determinants',
    },
  ],
};
