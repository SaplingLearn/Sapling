/**
 * What the sample student did across the term, as the app would record it:
 * when each lecture put its concepts on the map (an upload; new concepts
 * start at mastery 0, backend/services/documents/persistence.py:356), every
 * quiz they submitted (its length and score), and the few tutor turns that
 * adjusted a concept (backend/agents/tools/graph.py:345). No mastery is
 * typed here: ./history computes every value with the app's own rule
 * (./masteryAfter), and the term lands exactly on the sample semester
 * (../../sampleCourse) at the stage's Monday, 12 October.
 *
 * Under that rule mastery is earned an answer at a time (+0.03 right, −0.02
 * wrong), so a concept a student has quizzed twice is "struggling" however
 * well they did: that is how Eigenvalues stands at 31% on the stage.
 */
import { CS112, MA242, STAT101 } from './term';

/** When a lecture put each concept on the map. */
export const LECTURES: readonly [course: string, concept: string, on: string][] = [
  [MA242, 'Vectors', '2026-09-08'],
  [CS112, 'Big-O', '2026-09-08'],
  [STAT101, 'Probability', '2026-09-09'],
  [MA242, 'Matrices', '2026-09-10'],
  [CS112, 'Arrays', '2026-09-10'],
  [CS112, 'Linked lists', '2026-09-15'],
  [STAT101, 'Random variables', '2026-09-16'],
  [MA242, 'Vector spaces', '2026-09-17'],
  [CS112, 'Recursion', '2026-09-17'],
  [CS112, 'Sorting', '2026-09-22'],
  [STAT101, 'Normal distribution', '2026-09-23'],
  [MA242, 'Determinants', '2026-09-24'],
  [CS112, 'Hashing', '2026-09-29'],
  [STAT101, 'Sampling', '2026-09-30'],
  [MA242, 'Orthogonality', '2026-10-01'],
  [CS112, 'Binary trees', '2026-10-01'],
  [MA242, 'Eigenvalues', '2026-10-06'],
  [CS112, 'AVL rotations', '2026-10-06'],
  [STAT101, 'Confidence intervals', '2026-10-07'],
  [MA242, 'Diagonalization', '2026-10-08'],
  [CS112, 'Graphs', '2026-10-08'],
  [STAT101, 'Hypothesis testing', '2026-10-09'],
];

/** A submitted quiz (`of` questions, `right` of them right), or a tutor
 *  turn's adjustment (`delta`). Local time. */
export type TermEvent =
  | { kind: 'quiz'; course: string; concept: string; at: string; of: number; right: number }
  | { kind: 'tutor'; course: string; concept: string; at: string; delta: number };

const q = (course: string, concept: string, at: string, right: number, of = 10): TermEvent => ({ kind: 'quiz', course, concept, at, of, right });
const t = (course: string, concept: string, at: string, delta: number): TermEvent => ({ kind: 'tutor', course, concept, at, delta });

/** Per concept, in the order they happened. */
const BY_CONCEPT: readonly TermEvent[][] = [
  // MA 242
  [q(MA242, 'Vectors', '2026-09-11T16:20', 8), q(MA242, 'Vectors', '2026-09-18T16:40', 10), q(MA242, 'Vectors', '2026-09-25T16:45', 8), q(MA242, 'Vectors', '2026-10-02T17:00', 9)],
  [q(MA242, 'Matrices', '2026-09-14T18:10', 7), q(MA242, 'Matrices', '2026-09-21T17:30', 8), t(MA242, 'Matrices', '2026-09-23T20:15', 0.06), q(MA242, 'Matrices', '2026-09-28T17:10', 9), q(MA242, 'Matrices', '2026-10-03T11:30', 8)],
  [q(MA242, 'Vector spaces', '2026-09-19T15:00', 8), q(MA242, 'Vector spaces', '2026-09-24T18:00', 10), t(MA242, 'Vector spaces', '2026-09-27T19:20', 0.03), q(MA242, 'Vector spaces', '2026-10-01T18:40', 9)],
  [q(MA242, 'Determinants', '2026-09-29T19:00', 7), q(MA242, 'Determinants', '2026-10-02T18:15', 8), q(MA242, 'Determinants', '2026-10-08T18:20', 9)],
  [q(MA242, 'Orthogonality', '2026-10-03T12:00', 8), q(MA242, 'Orthogonality', '2026-10-06T19:05', 10)],
  [q(MA242, 'Eigenvalues', '2026-10-07T17:40', 6), t(MA242, 'Eigenvalues', '2026-10-08T20:30', 0.06), q(MA242, 'Eigenvalues', '2026-10-09T15:50', 7)],
  // CS 112
  [q(CS112, 'Big-O', '2026-09-12T11:05', 8), q(CS112, 'Big-O', '2026-09-19T12:10', 9), t(CS112, 'Big-O', '2026-09-22T21:00', 0.07), q(CS112, 'Big-O', '2026-09-27T14:00', 8), q(CS112, 'Big-O', '2026-10-04T13:00', 8)],
  [q(CS112, 'Arrays', '2026-09-13T15:20', 7), q(CS112, 'Arrays', '2026-09-20T14:30', 9), q(CS112, 'Arrays', '2026-09-27T14:30', 9), q(CS112, 'Arrays', '2026-10-04T13:30', 9)],
  [q(CS112, 'Linked lists', '2026-09-18T12:30', 8), q(CS112, 'Linked lists', '2026-09-25T12:00', 10), t(CS112, 'Linked lists', '2026-09-29T20:00', 0.02), q(CS112, 'Linked lists', '2026-10-03T12:40', 10)],
  [q(CS112, 'Recursion', '2026-09-20T15:10', 7), q(CS112, 'Recursion', '2026-09-27T15:00', 8), t(CS112, 'Recursion', '2026-10-01T21:10', 0.06), q(CS112, 'Recursion', '2026-10-04T14:10', 9)],
  [q(CS112, 'Sorting', '2026-09-25T12:40', 8), t(CS112, 'Sorting', '2026-09-30T20:40', 0.08), q(CS112, 'Sorting', '2026-10-04T14:40', 10)],
  [q(CS112, 'Hashing', '2026-10-02T12:00', 7), t(CS112, 'Hashing', '2026-10-06T21:00', 0.07), q(CS112, 'Hashing', '2026-10-10T13:15', 9)],
  [q(CS112, 'Binary trees', '2026-10-03T13:20', 6), t(CS112, 'Binary trees', '2026-10-07T21:20', 0.09), q(CS112, 'Binary trees', '2026-10-10T13:40', 9)],
  [q(CS112, 'AVL rotations', '2026-10-08T12:30', 8), q(CS112, 'AVL rotations', '2026-10-11T16:30', 2, 3)],
  // STAT 101
  [q(STAT101, 'Probability', '2026-09-14T19:40', 7), q(STAT101, 'Probability', '2026-09-21T19:30', 9), t(STAT101, 'Probability', '2026-09-24T20:10', 0.08), q(STAT101, 'Probability', '2026-10-01T19:30', 8), q(STAT101, 'Probability', '2026-10-08T19:30', 8)],
  [q(STAT101, 'Random variables', '2026-09-19T18:00', 8), q(STAT101, 'Random variables', '2026-09-26T18:30', 9), q(STAT101, 'Random variables', '2026-10-03T18:20', 9)],
  [q(STAT101, 'Normal distribution', '2026-09-26T19:00', 7), t(STAT101, 'Normal distribution', '2026-09-30T21:30', 0.07), q(STAT101, 'Normal distribution', '2026-10-05T19:40', 10)],
  [q(STAT101, 'Sampling', '2026-10-02T19:10', 6), t(STAT101, 'Sampling', '2026-10-06T20:20', 0.06), q(STAT101, 'Sampling', '2026-10-10T17:00', 8)],
  [q(STAT101, 'Confidence intervals', '2026-10-10T17:30', 7)],
];

/** Every event up to the stage's Monday, oldest first. */
export const EVENTS: readonly TermEvent[] = BY_CONCEPT.flat().sort((a, b) => a.at.localeCompare(b.at));
