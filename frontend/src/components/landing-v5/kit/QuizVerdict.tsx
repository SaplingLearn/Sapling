'use client';

/**
 * The stage quiz's two words of its own (bodies/stage/StageQuiz), around
 * the app's question screen and results pieces:
 *
 *   - QuizStanding, under a question not yet answered: where the concept
 *     stands, and that it moves when the quiz is submitted (not now). A
 *     tier mid-sentence is a word in the sentence ("is struggling").
 *   - QuizOutcome, once the quiz is submitted: the results screen's own
 *     reading (quiz/results: the concept's name and its move, "26% → 57% ·
 *     struggling → learning", the score rule, and the questions worth
 *     another look with their explanations), under the concept's mark
 *     growing from the mastery it had to the one it has, in the graph's
 *     mastery colours. No XP line (it needs an account) and no "Ask about
 *     this" (it needs the tutor).
 */
import { MissedList, buildMissedItems } from '@/components/quiz/results/MissedList';
import { masteryLine } from '@/components/quiz/results/QuizResults';
import '@/components/quiz/results/results.css';
import type { QuizSession } from '@/lib/quiz/types';
import { tierFor } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT } from '@/lib/landing/thread';
import { TierMark } from './TierMark';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** "Eigenvalues is struggling, at 26%." */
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
  const missed = buildMissedItems(session);
  // The results screen's own markup and words (quiz/results/QuizResults),
  // without its XP line, its learner block and its exits.
  return (
    <div className="quiz-results" data-testid="landing-quiz-outcome">
      <TierMark size={88} mastery={after} variant={{ kind: 'growth', before, after }} animate={animate} />
      <h2 className="h-serif quiz-results__name">{concept}</h2>
      <p className="quiz-results__delta" data-testid="quiz-results-mastery">
        {masteryLine(before, after, { before: tierFor(before), after: tierFor(after) }, false)}
      </p>
      <div className="quiz-results__rule">
        <span className="quiz-results__score" data-testid="quiz-results-score">
          {result.score} of {result.total} correct
        </span>
      </div>
      {missed.length > 0 ? (
        <MissedList items={missed} />
      ) : (
        <p className="quiz-results__perfect" data-testid="quiz-results-perfect">
          Nothing to review — every answer was right.{after > before ? ` ${concept} keeps growing on your tree.` : ''}
        </p>
      )}
    </div>
  );
}
