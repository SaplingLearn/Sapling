'use client';

/**
 * The Check chapter's quiz: the kit's QuizFrame (the question screen's own
 * pieces, quiz/question/QuizQuestion, and the results screen's own reading,
 * on the app's session machine and a fixture stand-in server), with three
 * differences the Thread page needs and the kit does not have yet:
 *
 *   - mastery moves by the app's own amounts (useThreadQuiz): one quiz can
 *     take Eigenvalues from struggling to learning, never to mastered;
 *   - no standing line under the question: the payoff beside the frame
 *     already says where Eigenvalues stands, and that it moves on submit;
 *   - once answered, the screen holds the height it had when the last
 *     answer was marked, so results shorter than the question do not pull
 *     the page up under the reader (a longer review still grows it), and
 *     the results sit in the middle of that height;
 *   - the screen's headings (the question, the concept on results) one
 *     level under the chapter's statement;
 *   - the results take focus at their move ("42% → 51% · struggling →
 *     learning"), and Start again is a new button, so a second Enter or
 *     Space never lands on it and wipes what was just shown;
 *   - the results seen where they land, caused by the press (so not a
 *     shift; at once under reduced motion): on a wide window, when the
 *     frame's top is above the window (a reader who scrolled to See results
 *     is past it), the results' top comes into view, beside the payoff; on a
 *     narrower one, where the payoff hangs under the frame, the payoff's
 *     line and map come into view if the results left them under the
 *     window;
 *   - on a touch screen the footer's controls (the pager and the button)
 *     are 44 px, as the page's other touch controls are.
 *
 * Keys, testids and the frame's name are the kit's, so the page's probes
 * and the kit's own tests read it the same way.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { itemView, verdictShown } from '@/components/quiz/question/questionView';
import {
  ChoiceAnswer, QuestionHeader, QuestionPager, QuestionPrompt, VerdictFeedback, shortcutIndex,
} from '@/components/quiz/question/QuizQuestion';
import '@/components/quiz/question/question.css';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tierFor } from '@/lib/graph/nodeStyle';
import { QUIZ_LENGTH } from '@/lib/landing/quizModel';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE } from '@/lib/landing/thread';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { ProductFrame, QuizOutcome, TIER_COLOR, TIER_SOLID, tierVar, type StageState } from '../../kit';
import { useThreadQuiz } from './useThreadQuiz';

const HINT = 'Keyboard: press A to D, or 1 to 4, to choose an answer. Enter submits your answer, then moves on.';
/** Where the results' top lands, clear of the site bar. */
const CLEAR = 112;
/** Where the payoff sits beside the frame (the chapter's lg). */
const WIDE = '(min-width: 1024px)';
/** Room kept under the payoff's foot when it is brought into view. */
const FOOT = 24;
/** The Check chapter's payoff (bodies/thread/Payoff): under the frame below
 *  the wide layout. */
const PAYOFF = '[data-testid=thread-payoff]';
/** The results' move, the app's line (quiz/results ResultsDelta). */
const MOVE = '[data-testid=quiz-results-mastery]';
/** The footer's controls (the pager's arrows and dots, the button) at
 *  44 px on a touch screen (selected by name and testid: a class's double
 *  underscore would read as spaces in a variant); the move's focus ring
 *  clear of its text. */
const SCREEN = cn(
  'quiz-question flex flex-1 p-[clamp(20px,_3vw,_40px)] [--quiz-q-stem-my:24px] max-sm:p-5',
  '[@media(pointer:coarse)]:[&_nav[aria-label=Questions]_button]:min-h-11 [@media(pointer:coarse)]:[&_nav[aria-label=Questions]_button]:min-w-11',
  '[@media(pointer:coarse)]:[&_[data-testid=landing-quiz-primary]]:min-h-11 [@media(pointer:coarse)]:[&_[data-testid=landing-quiz-primary]]:min-w-11',
  '[&_[data-testid=quiz-results-mastery]]:rounded-xs [&_[data-testid=quiz-results-mastery]]:outline-offset-4',
);

export interface ThreadQuizProps {
  /** The concept's mastery as the quiz opens (0..1). */
  mastery: number;
  /** The frame's reserved minimum (ProductFrame `reserve`, size grow). */
  reserve?: string;
  className?: string;
}

/** How far the window moves when the results land: wide, the results' top
 *  into view if the press left it above; narrower, the payoff's foot into
 *  view if the results left it below, but never so far that the results'
 *  move (which takes focus) leaves the top of the window: where the two
 *  cannot both be seen, the move stays, and the payoff's live line says
 *  the rest. */
function landingScroll(frame: HTMLElement, move: HTMLElement | null): number {
  if (window.matchMedia(WIDE).matches) {
    const top = frame.getBoundingClientRect().top;
    return top < CLEAR - 40 ? top - CLEAR : 0;
  }
  const payoff = frame.closest('section')?.querySelector(PAYOFF);
  if (!payoff) return 0;
  const over = payoff.getBoundingClientRect().bottom - (window.innerHeight - FOOT);
  const room = move ? move.getBoundingClientRect().top - CLEAR : over;
  return Math.max(0, Math.min(over, room));
}

/** When the results land: the window as landingScroll says, and focus on
 *  the results' move (held still: the window's move is the one above). */
function useResultsLanding(landed: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    const screen = ref.current;
    const frame = screen?.closest<HTMLElement>('[data-testid=landing-quiz]');
    if (!landed || !screen || !frame) return;
    const move = screen.querySelector<HTMLElement>(MOVE);
    const by = landingScroll(frame, move);
    if (by) window.scrollBy({ top: by, behavior: reduced ? 'auto' : 'smooth' });
    if (move) {
      move.tabIndex = -1;
      move.focus({ preventScroll: true });
    }
    // Only the landing itself: never again while the results stay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landed]);
  return ref;
}

/** Wide, once the results land, the screen holds the height it had as they
 *  were asked for (written to the node before paint: no frame at the
 *  shorter height), so the band never jumps up beside the payoff; a new
 *  quiz lets it go. Narrower, the payoff hangs under the frame, so shorter
 *  results bring it up into view, as they should. */
function useAnsweredFloor(ref: RefObject<HTMLDivElement | null>, landed: boolean) {
  const last = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (landed) {
      if (window.matchMedia(WIDE).matches) el.style.minHeight = `${last.current}px`;
      return;
    }
    el.style.minHeight = '';
    last.current = el.offsetHeight;
  });
}

/** The app's screen titles its question (and, on results, the concept) as
 *  an h2; on this page it sits inside the Check chapter, whose statement is
 *  the h2, so each is announced one level under it. Kit workaround: the
 *  app's QuestionPrompt and ResultsDelta take no heading level (kitIssues). */
function useNestedHeadings(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    ref.current?.querySelectorAll('h2').forEach((h) => h.setAttribute('aria-level', '3'));
  });
}

function QuizStage({ stage, mastery }: { stage: StageState; mastery: number }) {
  // The quiz opens where the concept stands, and Start again goes back there.
  const [opening] = useState(mastery);
  const { quiz, actions, primary, restart } = useThreadQuiz(opening);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const view = itemView(quiz.items[quiz.cursor]);
  const shown = verdictShown(quiz, view.item) ? view.verdict : null;
  const selectable = quiz.phase === 'active';
  const result = quiz.phase === 'results' ? quiz.result : null;
  const screenRef = useResultsLanding(Boolean(result));
  useAnsweredFloor(screenRef, Boolean(result));
  useNestedHeadings(screenRef);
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
      ref={screenRef}
      className={cn(SCREEN, TIER_SOLID)}
      style={tierVar(now)}
      data-phase={quiz.phase}
      data-testid="landing-quiz-screen"
      onKeyDown={onKeyDown}
    >
      <div className="quiz-question__col">
        <QuestionHeader concept={concept} format="multiple_choice" showFormat={false} difficulty={result ? '' : sentence(view.item?.question.difficulty)} />
        {/* Results inside the held height (useAnsweredFloor) sit in its
            middle, the spare split above and below them, never a hole under
            them. Only the spare: no floor (a phone), no added air. */}
        {result && <div className="quiz-question__grow min-h-0" />}
        {result ? (
          <QuizOutcome session={quiz} animate={stage !== 'static'} />
        ) : (
          // Keyed on the question, so each one arrives with the screen's own
          // short entrance.
          <div className="quiz-question__body" key={view.item?.question.id ?? quiz.cursor}>
            <QuestionPrompt item={view.item} format="multiple_choice" />
            <ChoiceAnswer view={view} shown={shown} selectable={selectable} actions={actions} primary={primary} hint={HINT} />
            <VerdictFeedback feedbackRef={feedbackRef} shown={shown} format="multiple_choice" correctLabel={shown ? view.options[shown.correctIndex]?.label : undefined} />
          </div>
        )}
        <div className="quiz-question__grow" />
        <div className="quiz-question__footer">
          <span aria-hidden="true" />
          {result ? <span aria-hidden="true" /> : <QuestionPager session={quiz} actions={actions} busy={false} quizLength={QUIZ_LENGTH} />}
          {/* Keyed apart: Start again is a new element, never the pressed
              See results with its focus. */}
          {result ? (
            <Button key="restart" variant="primary" data-testid="landing-quiz-primary" onClick={restart}>Start again</Button>
          ) : (
            <Button key="primary" variant="primary" data-testid="landing-quiz-primary" data-action={primary.action} disabled={!primary.enabled} onClick={primary.activate}>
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

export function ThreadQuiz({ mastery, reserve = 'min-h-[clamp(500px,_60svh,_580px)]', className }: ThreadQuizProps) {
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
      {(stage) => <QuizStage stage={stage} mastery={mastery} />}
    </ProductFrame>
  );
}
