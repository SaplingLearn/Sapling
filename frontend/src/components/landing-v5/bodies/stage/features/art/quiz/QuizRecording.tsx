'use client';

/**
 * A quiz on Eigenvalues in the app's own quiz page, played like a screen
 * recording of a student taking it (./reel): the page's bar ("Quiz"), then
 * the question screen itself (components/quiz/question/QuizQuestion: the
 * concept, its skill chip, the format and the difficulty over the question,
 * the stem with where it came from, the answer rows, "How sure are you?",
 * the verdict card, "This question is confusing" and "Ask about this", and
 * the Leave | pager | Submit footer), and once the quiz is submitted the
 * results screen (components/quiz/results/QuizResults: the concept's node
 * grown on its patch of the tree, the mastery line, the score, the question
 * worth another look and the ways out).
 *
 * Nothing on screen is drawn for the recording. The session is the app's
 * own state machine on the card's fixture stand-in server (./useFeatureQuiz,
 * lib/landing/features/quiz); the reel clicks the screen's own buttons, so
 * the answer rows mark themselves, the pager keeps its tally and the
 * footer's one button turns Submit, Next, See results and Scoring… as it
 * does in the app. Each click shows as a press (a short scale).
 *
 * No request leaves and nothing is written: the screens' only calls (Ask
 * about this, the leave dialog's save) are never pressed. The page is inert
 * and one picture to a screen reader (RecordingWindow).
 */
import type { CSSProperties, MouseEvent } from 'react';
import { QuizQuestion, type QuizConceptSummary } from '@/components/quiz/question/QuizQuestion';
import { QuizResults } from '@/components/quiz/results/QuizResults';
import '@/components/quiz/quiz.css';
import { TopBar } from '@/components/TopBar';
import { siblingsFor } from '@/lib/graph/neighbourhood';
import { tierFor } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE, THREAD_COURSE_COLOR, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import type { QuizSession } from '@/lib/quiz/types';
import type { QuizActions } from '@/lib/quiz/useQuizSession';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { QUIZ_REEL } from './reel';
import { useFeatureQuiz } from './useFeatureQuiz';

export const QUIZ_LABEL =
  'A recording of a quiz on Eigenvalues in Sapling: an easy question answered right, a typed answer marked correct, a harder question missed with the right answer explained, and the results moving Eigenvalues from 26% to 47%.';

/** The concept as the quiz screen is handed it: where it stood when the
 *  quiz began. */
const CONCEPT: QuizConceptSummary = {
  id: THREAD_CONCEPT_ID,
  name: THREAD_CONCEPT,
  courseCode: THREAD_COURSE_CODE,
  color: THREAD_COURSE_COLOR,
  tier: tierFor(THREAD_START_MASTERY),
  mastery: THREAD_START_MASTERY,
};

/** Its patch of the tree on the results screen. */
const NEIGHBOURHOOD = { siblings: siblingsFor(THREAD_CONCEPT_ID, [...SAMPLE_GRAPH.nodes], [...SAMPLE_GRAPH.edges]) };

/** The course's colour, bound as the quiz page binds it (QuizScreen). */
const ACCENT = { '--quiz-accent': THREAD_COURSE_COLOR } as CSSProperties;

/** The page's two layouts (quiz.css), as QuizScreen picks them. */
const BODY = { question: 'quiz-body quiz-body--question', results: 'quiz-body quiz-body--results' } as const;
const COLUMN = { question: 'quiz-col quiz-col--question', results: 'quiz-col quiz-col--results' } as const;

/** The stem's air a step tighter than the page's 44 px, as the loop's
 *  stacked quiz has it, so a question and its verdict share the frame. Pieces
 *  the screen shows at once arrive instead: "Ask about this" and a typed
 *  answer's mark. */
const PAGE = cn(
  '[&_.quiz-question]:[--quiz-q-stem-my:24px]',
  '[&_[data-testid=quiz-ask]]:[transition:opacity_300ms_var(--ease-out),translate_300ms_var(--ease-out)] [&_[data-testid=quiz-ask]]:starting:opacity-0 [&_[data-testid=quiz-ask]]:starting:translate-x-1',
  '[&_[data-testid=quiz-written]_span[aria-hidden=true]]:[transition:opacity_260ms_var(--ease-out),scale_260ms_var(--ease-out)] [&_[data-testid=quiz-written]_span[aria-hidden=true]]:starting:opacity-0 [&_[data-testid=quiz-written]_span[aria-hidden=true]]:starting:scale-90',
);

const PRESS: Keyframe[] = [{ transform: 'scale(1)' }, { transform: 'scale(0.96)', offset: 0.35 }, { transform: 'scale(1)' }];

/** A click in the page shows as a press of what was clicked. */
const pressed = (e: MouseEvent) => {
  const hit = e.target instanceof Element ? e.target.closest('button') : null;
  if (hit && 'animate' in hit) hit.animate(PRESS, { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
};

/** The quiz page on `session`: its bar, then the question screen or, once
 *  the quiz is submitted, the results screen, as QuizScreen lays them out. */
export function QuizPage({ session, actions }: { session: QuizSession; actions: QuizActions }) {
  const layout = session.phase === 'results' ? 'results' : 'question';
  return (
    <div className="quiz-root flex flex-col pb-10" style={ACCENT} onClickCapture={pressed}>
      <TopBar title="Quiz" subtitle="Test what you know." />
      <div className={BODY[layout]}>
        <div className={COLUMN[layout]}>
          {layout === 'results' ? (
            <QuizResults session={session} actions={actions} concept={CONCEPT} neighbourhood={NEIGHBOURHOOD} prefersReducedMotion={false} />
          ) : (
            <QuizQuestion session={session} actions={actions} config={null} concept={CONCEPT} userId="" courseId={THREAD_COURSE_ID} />
          )}
        </div>
      </div>
    </div>
  );
}

export function QuizRecording({ playing }: { playing: boolean }) {
  const { session, actions, act, restart } = useFeatureQuiz();
  const { windowRef, pageRef, take } = useCardRecording({ reel: QUIZ_REEL, playing, onAct: act, onRestart: restart });
  return (
    <RecordingWindow label={QUIZ_LABEL} scale="[zoom:0.6]" windowRef={windowRef} pageRef={pageRef} pageClassName={PAGE}>
      <QuizPage key={take} session={session} actions={actions} />
    </RecordingWindow>
  );
}
