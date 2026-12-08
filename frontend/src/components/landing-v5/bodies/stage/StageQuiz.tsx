'use client';

/**
 * The quiz at Check: the stage's quiz state (./useStageQuiz: the kit's,
 * the app's own session machine on the fixture stand-in server, scored by
 * the app's own rule) laid out in the question screen's own pieces
 * (quiz/question/QuizQuestion: the header, the stem, the answer rows, the
 * verdict card, the pager) and, once submitted, the results screen's
 * reading (kit/QuizOutcome). The kit's QuizFrame draws the same quiz; the
 * stage draws its own for its results footer and its scoring.
 *
 *   - `fit="frame"` (the pinned stage, a box of fixed height): its air
 *     follows the box's height (container query units, ./checkFit), the
 *     question screen's own spacing in a tall frame, a compact one in the
 *     shortest frame that pins, so a question answered wrong never runs
 *     past the frame; the results show the first question worth another
 *     look and say how many more, so they fit and the page never stops.
 *   - `fit="grow"` (the stacked page): the question screen's own spacing,
 *     every missed question listed.
 *   - Submit grades the question (mastery does not move); See results
 *     submits the quiz, and only then the concept moves (the thread store,
 *     so Grow shows it). Once submitted, the footer's button is "See it on
 *     the map" (to Grow), and focus goes to the outcome's heading; "Start
 *     again" is a quiet link, so a second Enter never wipes the result.
 *   - The outcome's heading (the results screen's h2) is a level-4 heading
 *     here, under the stage's h2 and its steps' h3.
 *
 * The concept's marks wear the graph's mastery colours (kit/TierMark). Keys:
 * A to D or 1 to 4 choose, Enter is the footer's button.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { buildMissedItems } from '@/components/quiz/results/MissedList';
import { itemView, verdictShown } from '@/components/quiz/question/questionView';
import { ChoiceAnswer } from '@/components/quiz/question/AnswerField';
import { QuestionHeader, QuestionPager } from '@/components/quiz/question/QuestionChrome';
import { QuestionPrompt, VerdictFeedback, shortcutIndex } from '@/components/quiz/question/QuizQuestion';
import '@/components/quiz/question/question.css';
import { Button } from '@/components/ui';
import { tierFor } from '@/lib/graph/nodeStyle';
import { QUIZ_LENGTH } from '@/lib/landing/quizModel';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { QuizOutcome, QuizStanding, TIER_COLOR, TIER_SOLID, tierVar, type LandingQuizState } from '../../kit';
import { FIT_DENSITY, FIT_OPTION_GAP } from './checkFit';

/** The results at landing scale: the move, the score and the count of
 *  questions worth another look at 16 px (the app's 12 and 13 are a
 *  screen's chrome), the missed question at 18. */
const RESULTS =
  '[&_[data-testid=quiz-results-mastery]]:text-lg [&_[data-testid=quiz-results-mastery]]:text-text [&_[data-testid=quiz-results-score]]:text-lg [&_.quiz-missed>.label-micro]:text-lg [&_.quiz-missed__stem]:text-xl';
/** On a touch screen the pager's steps and the footer's button are 44 px
 *  targets (the app's are 32 and 39 px: a pointer's sizes). */
const TOUCH =
  '[@media(pointer:coarse)]:[&_.quiz-question__step]:h-11 [@media(pointer:coarse)]:[&_.quiz-question__step]:w-11 [@media(pointer:coarse)]:[&_.quiz-question__footer_.btn]:min-h-11';
/** In a fixed frame, one missed question ("and 1 more" says the rest). */
const ONE_MISSED = '[&_.quiz-missed>div[data-testid]~div[data-testid]]:hidden';
/** Each fit's box and air. */
const BOX = {
  frame: 'relative flex min-h-0 flex-1 flex-col overflow-y-auto [container-type:size]',
  grow: 'flex flex-1 flex-col',
} as const;
const AIR = {
  frame: cn(FIT_DENSITY, FIT_OPTION_GAP, ONE_MISSED),
  grow: 'p-[clamp(20px,_3vw,_40px)] [--quiz-q-stem-my:24px] max-sm:p-5',
} as const;
const QUIET_LINK = 'inline-flex min-h-11 cursor-pointer items-center justify-self-start rounded-xs border-0 bg-transparent p-0 text-base font-semibold text-text-dim underline underline-offset-4 hover:text-text';

const HINT = 'Keyboard: press A to D, or 1 to 4, to choose an answer. Enter submits your answer, then moves on.';

export const QUIZ_SUMMARY = `A ${QUIZ_LENGTH}-question quiz on ${THREAD_CONCEPT}: each answer is marked as you give it, and the concept's mastery moves when the quiz is submitted.`;

/** "easy" as the badge writes it. */
const sentence = (v: string | undefined) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : '');

export type QuizFit = keyof typeof BOX;

export interface StageQuizProps {
  state: LandingQuizState;
  fit?: QuizFit;
  /** The mastery the quiz opened at. */
  opening: number;
  /** Once submitted: to Grow. */
  onSeeMap: () => void;
}

/** The results screen's heading, one level under the stage's steps. */
function useOutcomeLevel(screenRef: RefObject<HTMLDivElement | null>, submitted: boolean) {
  useLayoutEffect(() => {
    if (submitted) screenRef.current?.querySelector('[data-testid=landing-quiz-outcome] h2')?.setAttribute('aria-level', '4');
  }, [screenRef, submitted]);
}

export function StageQuiz({ state, fit = 'frame', opening, onSeeMap }: StageQuizProps) {
  const { quiz, actions, primary, restart } = state;
  const still = usePrefersReducedMotion();
  const feedbackRef = useRef<HTMLDivElement>(null);
  const view = itemView(quiz.items[quiz.cursor]);
  const shown = verdictShown(quiz, view.item) ? view.verdict : null;
  const result = quiz.phase === 'results' ? quiz.result : null;
  const now = result?.mastery_after ?? opening;
  const more = result && fit === 'frame' ? Math.max(0, buildMissedItems(quiz).length - 1) : 0;
  const concept = { id: THREAD_CONCEPT_ID, name: THREAD_CONCEPT, courseCode: THREAD_COURSE_CODE, color: TIER_COLOR, tier: tierFor(now), mastery: now };

  // A verdict only lands after a press in the frame: it takes focus, as the
  // question screen's does, so it is heard.
  useEffect(() => {
    if (shown) feedbackRef.current?.focus({ preventScroll: true });
  }, [shown, quiz.cursor]);
  // Next and See results replace what held focus: a reader working the quiz
  // keeps their place (the new question's answers) rather than being
  // dropped at the top of the page; and the results take focus whatever
  // held it in the quiz (their heading is heard, and the button under the
  // reader's finger is not Start again).
  const screenRef = useRef<HTMLDivElement>(null);
  useOutcomeLevel(screenRef, result !== null);
  useEffect(() => {
    const screen = screenRef.current;
    if (!screen?.dataset.used) return;
    const active = document.activeElement;
    const lost = !active || active === document.body;
    if (!lost && !(quiz.phase === 'results' && screen.contains(active))) return;
    const target = screen.querySelector<HTMLElement>('[role=radio][tabindex="0"], [data-testid=landing-quiz-outcome] h2');
    if (target && !target.matches('[role=radio]')) target.tabIndex = -1;
    target?.focus({ preventScroll: true });
  }, [quiz.cursor, quiz.phase]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || result) return;
    if (e.key === 'Enter') {
      // Enter on a control of its own (the pager, the footer) is that control's.
      const own = e.target instanceof HTMLElement && e.target.tagName === 'BUTTON' && e.target.getAttribute('role') !== 'radio';
      if (!primary.enabled || own) return;
      e.preventDefault();
      primary.activate();
      return;
    }
    const index = shortcutIndex(e.key);
    if (quiz.phase !== 'active' || index === null || index >= view.options.length) return;
    e.preventDefault();
    actions.select(index);
  };

  return (
    // In a frame, the box its air is measured against: the layer.
    <div className={BOX[fit]}>
      <div
        className={cn('quiz-question flex flex-1', AIR[fit], TIER_SOLID, RESULTS, TOUCH)}
        style={tierVar(now)}
        data-phase={quiz.phase}
        data-testid="landing-quiz-screen"
        ref={screenRef}
        onKeyDown={onKeyDown}
        // Marks the quiz as in use, so a focus hand-on never steals focus
        // from a reader who has not touched it.
        onPointerDownCapture={(e) => { e.currentTarget.dataset.used = '1'; }}
        onKeyDownCapture={(e) => { e.currentTarget.dataset.used = '1'; }}
      >
        <div className="quiz-question__col">
          <QuestionHeader concept={concept} format="multiple_choice" formatTagKey="multiple_choice" showFormat={false} difficulty={result ? '' : sentence(view.item?.question.difficulty)} />
          {result ? (
            // In a frame, the outcome sits in the room between the header
            // and the footer, not on top of a gap.
            <div className={cn(fit === 'frame' && 'my-auto pt-3')}>
              <QuizOutcome session={quiz} animate={!still} />
              {more > 0 && <p className="m-0 mt-1 text-base text-text-dim" data-testid="landing-quiz-more">and {more} more</p>}
            </div>
          ) : (
            <>
              {/* In a frame, the question sits between the header and the
                  footer, the air split above and below it (none in the
                  shortest frame). */}
              {fit === 'frame' && <div className="quiz-question__grow !min-h-0" />}
              {/* Keyed on the question: each arrives with the screen's own entrance. */}
              <div className="quiz-question__body" key={view.item?.question.id ?? quiz.cursor}>
                <QuestionPrompt item={view.item} format="multiple_choice" />
                <ChoiceAnswer view={view} shown={shown} selectable={quiz.phase === 'active'} actions={actions} primary={primary} hint={HINT} />
                <VerdictFeedback feedbackRef={feedbackRef} shown={shown} format="multiple_choice" correctLabel={shown ? view.options[shown.correctIndex]?.label : undefined} />
                {!shown && <QuizStanding mastery={opening} />}
              </div>
            </>
          )}
          {!(result && fit === 'frame') && <div className="quiz-question__grow min-h-3" />}
          <div className="quiz-question__footer">
            {result ? (
              <button type="button" data-testid="landing-quiz-restart" onClick={restart} className={QUIET_LINK}>
                Start again
              </button>
            ) : (
              <span aria-hidden="true" />
            )}
            {result ? <span aria-hidden="true" /> : <QuestionPager session={quiz} actions={actions} busy={false} quizLength={QUIZ_LENGTH} />}
            {result ? (
              <Button key="see-map" variant="primary" data-testid="landing-stage-see-map" onClick={onSeeMap}>See it on the map</Button>
            ) : (
              <Button variant="primary" data-testid="landing-quiz-primary" data-action={primary.action} disabled={!primary.enabled} onClick={primary.activate}>
                {primary.label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
