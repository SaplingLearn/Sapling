/**
 * How the app moves a concept's mastery, ported so the sample term's history
 * (./history) is computed rather than typed in.
 *
 * A submitted quiz: backend/services/quiz/config.py:106 `mastery_after`,
 *
 *     after = clamp01(before + correct * 0.03 - wrong * 0.02)
 *
 * (MASTERY_DELTA_PER_CORRECT / _PER_WRONG at :102-103), called by the submit
 * route at backend/services/quiz/submission.py:352. A quiz has 1 to 10
 * questions and the app offers 3, 5 or 10 (config.py:48, :61, :65).
 *
 * A tutor turn: backend/agents/tools/graph.py:345 `update_mastery_tool`
 * moves an existing concept by a delta the tutor picks, held inside
 * [-0.1, 0.3] per turn (graph.py:77-78, `_within_turn_band` :269); the
 * graph write clamps the score to [0, 1].
 */

export const QUIZ_LENGTHS = [3, 5, 10] as const;
export const PER_CORRECT = 0.03;
export const PER_WRONG = 0.02;
export const TUTOR_MIN = -0.1;
export const TUTOR_MAX = 0.3;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The mastery after a quiz of `total` questions with `score` right. */
export function masteryAfter(before: number, score: number, total: number): number {
  const wrong = Math.max(0, total - score);
  return clamp01(before + score * PER_CORRECT - wrong * PER_WRONG);
}

/** The mastery after one tutor turn's adjustment, held to the turn's band. */
export function masteryAfterTutor(before: number, delta: number): number {
  return clamp01(before + Math.max(TUTOR_MIN, Math.min(TUTOR_MAX, delta)));
}
