'use client';

/**
 * A quiz on the thread concept, live, run the way the app runs one: the
 * question screen's own pieces (quiz/question/QuizQuestion: the header with
 * the concept's mark and the question's difficulty, the stem, the answer
 * rows, the verdict card, the pager) and the results screen's own reading
 * (quiz/results), driven by the app's own session machine on a fixture
 * stand-in for the server (lib/landing/quizModel).
 *
 *   - The quiz's three questions are picked when it opens, the difficulty
 *     mix set by the concept's mastery (adaptive mode). An answer never
 *     changes the questions after it.
 *   - Submit grades the question on screen: right or wrong, the question's
 *     explanation, the right answer marked. Mastery does not move.
 *   - See results submits the quiz: now, and only now, the concept's
 *     mastery moves, the results reading says by how much, and the thread
 *     store carries it to the graph.
 *
 * The concept's marks wear the graph's mastery colours (kit/TierMark), not
 * the course's. What needs a signed-in student is not here: Leave, "This
 * question is confusing", "Ask about this", the XP line and the results
 * screen's exits. Start again opens a new quiz at the opening mastery.
 *
 * The frame reserves the unanswered screen's height; a verdict card or the
 * results reading may grow it.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { itemView, verdictShown } from '@/components/quiz/question/questionView';
import {
  ChoiceAnswer, QuestionHeader, QuestionPager, QuestionPrompt, VerdictFeedback, shortcutIndex,
} from '@/components/quiz/question/QuizQuestion';
import '@/components/quiz/question/question.css';
import { Button } from '@/components/ui';
import { tierFor } from '@/lib/graph/nodeStyle';
import { QUIZ_LENGTH } from '@/lib/landing/quizModel';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE, getThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { ProductFrame } from './ProductFrame';
import { QuizOutcome, QuizStanding } from './QuizVerdict';
import { TIER_COLOR, TIER_SOLID, tierVar } from './TierMark';
import type { StageState } from './types';
import { useLandingQuiz, type QuizResultEvent } from './useLandingQuiz';

const HINT = 'Keyboard: press A to D, or 1 to 4, to choose an answer. Enter submits your answer, then moves on.';

export interface QuizFrameProps {
  /** The concept's mastery as the quiz opens (0..1). Default: the thread
   *  store's, when the frame first mounts. */
  mastery?: number;
  /** Told once the quiz is submitted, after the store has the new mastery. */
  onResult?: (result: QuizResultEvent) => void;
  /** The frame's reserved minimum (ProductFrame `reserve`, size grow). */
  reserve?: string;
  className?: string;
}

function QuizStage({ stage, mastery, onResult }: { stage: StageState; mastery?: number; onResult?: (r: QuizResultEvent) => void }) {
  // Read once, when the frame first mounts: the quiz opens where the
  // concept stands then, and Start again goes back there.
  const [opening] = useState(() => mastery ?? getThreadMastery());
  const { quiz, actions, primary, restart } = useLandingQuiz(opening, onResult);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const view = itemView(quiz.items[quiz.cursor]);
  const shown = verdictShown(quiz, view.item) ? view.verdict : null;
  const selectable = quiz.phase === 'active';
  const result = quiz.phase === 'results' ? quiz.result : null;
  // The header's mark: where the concept stands, which moves only once the
  // quiz is submitted.
  const now = result?.mastery_after ?? opening;
  const concept = {
    id: THREAD_CONCEPT_ID, name: THREAD_CONCEPT, courseCode: THREAD_COURSE_CODE,
    color: TIER_COLOR, tier: tierFor(now), mastery: now,
  };

  // A verdict only ever lands after a press in the frame: its line takes
  // focus, as the question screen's does, so it is heard.
  useEffect(() => {
    if (shown) feedbackRef.current?.focus({ preventScroll: true });
  }, [shown, quiz.cursor]);

  // The question screen's keys, less the ones that need a signed-in student
  // (Escape leaves): A to D or 1 to 4 choose, Enter is the footer's button.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || result) return;
    if (e.key === 'Enter') {
      if (!primary.enabled) return;
      e.preventDefault();
      primary.activate();
      return;
    }
    const index = shortcutIndex(e.key);
    if (!selectable || index === null || index >= view.options.length) return;
    e.preventDefault();
    actions.select(index);
  };

  return (
    <div
      className={cn('quiz-question flex flex-1 p-[clamp(20px,_3vw,_40px)] [--quiz-q-stem-my:24px] max-sm:p-5', TIER_SOLID)}
      style={tierVar(now)}
      data-phase={quiz.phase}
      data-testid="landing-quiz-screen"
      onKeyDown={onKeyDown}
    >
      <div className="quiz-question__col">
        <QuestionHeader concept={concept} format="multiple_choice" showFormat={false} difficulty={result ? '' : sentence(view.item?.question.difficulty)} />
        {result ? (
          <QuizOutcome session={quiz} animate={stage !== 'static'} />
        ) : (
          // Keyed on the question, so each one arrives with the screen's own
          // short entrance.
          <div className="quiz-question__body" key={view.item?.question.id ?? quiz.cursor}>
            <QuestionPrompt item={view.item} format="multiple_choice" />
            <ChoiceAnswer view={view} shown={shown} selectable={selectable} actions={actions} primary={primary} hint={HINT} />
            <VerdictFeedback feedbackRef={feedbackRef} shown={shown} format="multiple_choice" correctLabel={shown ? view.options[shown.correctIndex]?.label : undefined} />
            {!shown && <QuizStanding mastery={opening} />}
          </div>
        )}
        <div className="quiz-question__grow" />
        <div className="quiz-question__footer">
          <span aria-hidden="true" />
          {result ? <span aria-hidden="true" /> : <QuestionPager session={quiz} actions={actions} busy={false} quizLength={QUIZ_LENGTH} />}
          {result ? (
            <Button variant="primary" data-testid="landing-quiz-primary" onClick={restart}>Start again</Button>
          ) : (
            <Button variant="primary" data-testid="landing-quiz-primary" data-action={primary.action} disabled={!primary.enabled} onClick={primary.activate}>
              {primary.label}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** "easy" as the badge writes it. */
const sentence = (v: string | undefined) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : '');

export function QuizFrame({ mastery, onResult, reserve = 'min-h-[clamp(500px,_60svh,_580px)]', className }: QuizFrameProps) {
  return (
    <ProductFrame
      name="Quiz"
      summary={`A ${QUIZ_LENGTH}-question quiz on ${THREAD_CONCEPT}: each answer is marked as you give it, and the concept's mastery moves when the quiz is submitted.`}
      role="operable"
      touch="interactive"
      size="grow"
      reserve={reserve}
      className={className}
      testid="landing-quiz"
    >
      {(stage) => <QuizStage stage={stage} mastery={mastery} onResult={onResult} />}
    </ProductFrame>
  );
}
