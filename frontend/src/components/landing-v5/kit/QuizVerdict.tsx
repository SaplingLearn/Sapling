'use client';

/**
 * The quiz frame's two words of its own (kit/QuizFrame), around the app's
 * question screen and results pieces:
 *
 *   - QuizStanding, under a question not yet answered: where the concept
 *     stands, and that it moves when the quiz is submitted (not now). A
 *     tier mid-sentence is a word in the sentence ("is struggling").
 *   - QuizOutcome, once the quiz is submitted: the results screen's own
 *     reading (quiz/results: the concept's name and its move, "31% → 46% ·
 *     struggling → learning", the score rule, and the questions worth
 *     another look with their explanations), under the concept's mark
 *     growing from the mastery it had to the one it has, in the graph's
 *     mastery colours. No XP line (it needs an account) and no "Ask about
 *     this" (it needs the tutor).
 */
import { buildMissedItems } from '@/components/quiz/results/MissedList';
import { ResultsDelta, ResultsReview, ResultsScore } from '@/components/quiz/results/QuizResults';
import type { QuizSession } from '@/lib/quiz/types';
import { tierFor } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT } from '@/lib/landing/thread';
import { TierMark } from './TierMark';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** "Eigenvalues is struggling, at 31%." */
export const standingLine = (mastery: number, concept = THREAD_CONCEPT) => `${concept} is ${tierFor(mastery)}, at ${pct(mastery)}.`;

export function QuizStanding({ mastery, concept = THREAD_CONCEPT }: { mastery: number; concept?: string }) {
  return (
    <div className="flex items-start gap-3">
      <TierMark size={30} mastery={mastery} />
      <p className="m-0 text-base leading-[1.5] text-text-dim" data-testid="landing-quiz-standing">
        <span className="text-text">{standingLine(mastery, concept)}</span> It moves when the quiz is submitted.
      </p>
    </div>
  );
}

export function QuizOutcome({ session, animate, concept = THREAD_CONCEPT }: {
  /** A submitted session (phase results, with its result). */
  session: QuizSession;
  animate: boolean;
  concept?: string;
}) {
  const result = session.result;
  if (!result) return null;
  const { mastery_before: before, mastery_after: after } = result;
  return (
    <div className="quiz-results" data-testid="landing-quiz-outcome">
      <TierMark size={88} mastery={after} variant={{ kind: 'growth', before, after }} animate={animate} />
      <ResultsDelta name={concept} before={before} after={after} tierBefore={tierFor(before)} />
      <ResultsScore score={result.score} total={result.total} xp={null} />
      <ResultsReview missed={buildMissedItems(session)} conceptName={concept} />
    </div>
  );
}
