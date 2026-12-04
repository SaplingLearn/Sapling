/**
 * How the 'stage' body moves the thread concept once a quiz is submitted:
 * the app's own rule, not the kit's fixture rule. The app scores a quiz as
 * graded evidence (backend services/quiz/submission.py `_quiz_evidence`: one
 * observation per question, channel "mc", full weight, in question order)
 * and folds each observation into the concept's belief with Bayesian
 * Knowledge Tracing (backend learning/bkt.py `update`, parameters from
 * learning/params.py). This file is that arithmetic, for the mc channel
 * only:
 *
 *   posterior   right: p(1 − S) / (p(1 − S) + (1 − p)G)
 *               wrong: pS / (pS + (1 − p)(1 − G))
 *   learn step  p + (1 − p)T          (full weight only)
 *   cap         BKT_P_MAX
 *
 * So a quiz can lower a concept as well as raise it, and the order matters:
 * from 31%, right, right, wrong ends at 61%; one right of three at 20%.
 * stage.test.ts holds the numbers to the backend's.
 */

/** learning/params.py CHANNELS.mc and the shared constants. */
export const BKT = { guess: 0.25, slip: 0.1, learn: 0.15, max: 0.999 } as const;

/** One mc observation at full weight (learning/bkt.py `update`). */
export function bktUpdate(p: number, correct: boolean): number {
  const { guess, slip, learn, max } = BKT;
  const num = correct ? p * (1 - slip) : p * slip;
  const den = correct ? num + (1 - p) * guess : num + (1 - p) * (1 - guess);
  const post = den === 0 ? p : num / den;
  return Math.min(max, Math.max(0, post + (1 - post) * learn));
}

/** The concept's mastery once a quiz with these outcomes (in question
 *  order) is submitted; to the hundredth, as the page shows it. */
export function masteryAfterSubmit(before: number, outcomes: readonly boolean[]): number {
  const after = outcomes.reduce((p, right) => bktUpdate(p, right), before);
  return Math.round(after * 100) / 100;
}
