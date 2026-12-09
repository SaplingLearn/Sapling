/**
 * What the stage's Exam 2 guide says inside its sections (./guide), in the
 * study-guide contract's own item shapes (lib/studyGuide/types), so the
 * app's reader draws them as it draws a guide from the server: the
 * section the student is weakest on gets their quiz mistakes, a worked
 * example and a check question; the one they have not started, its key
 * terms; the one they are learning, a check question; the mastered one,
 * its one line (the reader's own). Only blocks the reader draws without
 * its math renderer, so the landing never loads it.
 *
 * A check's answer and explanations are filled in here (the server holds
 * them back until the student answers): the landing's recording answers
 * one (components/landing-v5/bodies/stage/ready/reel).
 */
import type { Item } from '@/lib/studyGuide/types';

const LECTURE_14 = 'document:ma242-lecture-14';
const QUIZZES = 'quiz-history';

/** The section ids of the guide (./guide's SECTIONS) to their items. */
export const GUIDE_PAGES: Record<string, Item[]> = {
  eigenvalues: [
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
