'use client';

/**
 * The recorded quiz at Check, playing itself while Check is in view (owner,
 * 2026-12-09: people will not think to click it, so it answers itself and
 * shows the right and the wrong answers). It is the run Grow replays
 * (story RECORDED_OUTCOMES: the two easy questions right, the medium one
 * missed, 26% to 57%), answered on the app's own question screen: an
 * answer is chosen, Submit marks it, the verdict holds long enough to
 * read (a miss longer: it says the right answer), Next; See results
 * submits, and the concept moves only then, on the results screen. After
 * the results it starts over. Each press is a pressed control (a short
 * scale), so it reads as clicks. Off screen it waits where it is.
 *
 * Pure beats (nextBeat) and the timer that plays them; the state is the
 * recording's own (useStageQuiz `record: false`), so it never writes the
 * thread store: Grow's recording is the same run.
 */
import { useEffect, type RefObject } from 'react';
import { itemView, verdictShown } from '@/components/quiz/question/questionView';
import { RECORDED_OUTCOMES } from '@/lib/landing/bodies/stage/story';
import { THREAD_QUESTIONS, type LandingQuiz } from '@/lib/landing/quizModel';
import type { LandingQuizState } from '../../kit';

/** How long each beat waits before it acts, ms. */
export const BEAT = {
  /** A question on screen, before its answer is chosen. */
  choose: 1400,
  /** An answer chosen, before Submit. */
  submit: 700,
  /** A right answer's verdict, read. */
  right: 2000,
  /** A wrong one's (it names the right answer). */
  wrong: 3200,
  /** The results, before it starts over. */
  results: 5600,
} as const;

export type Beat =
  | { after: number; act: 'choose'; index: number }
  | { after: number; act: 'submit' | 'next' | 'again' };

/** The option the recording chose for the question at `at` (its id
 *  `id`): the key where the recorded answer was right, the next option
 *  along where it was missed. */
export function recordedChoice(id: number | string | undefined, at: number): number | null {
  const q = THREAD_QUESTIONS.find((x) => x.id === id);
  if (!q) return null;
  return RECORDED_OUTCOMES[at] ? q.correct : (q.correct + 1) % q.options.length;
}

/** What the recording does next on `quiz`, and how long it waits first;
 *  null when there is nothing to do yet. */
export function nextBeat(quiz: LandingQuiz): Beat | null {
  if (quiz.phase === 'results') return { after: BEAT.results, act: 'again' };
  if (quiz.phase !== 'active' && quiz.phase !== 'answered') return null;
  const view = itemView(quiz.items[quiz.cursor]);
  if (!view.item) return null;
  if (verdictShown(quiz, view.item)) return { after: RECORDED_OUTCOMES[quiz.cursor] ? BEAT.right : BEAT.wrong, act: 'next' };
  if (view.hasAnswer) return { after: BEAT.submit, act: 'submit' };
  const index = recordedChoice(view.item.question.id, quiz.cursor);
  return index === null ? null : { after: BEAT.choose, act: 'choose', index };
}

const PRESS: Keyframe[] = [{ transform: 'scale(1)' }, { transform: 'scale(0.97)', offset: 0.35 }, { transform: 'scale(1)' }];
const press = (el: Element | null | undefined) => el?.animate(PRESS, { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' });

/** Plays `recording` on the question screen `screen` while `playing`. */
export function useQuizRecording(recording: LandingQuizState | null, playing: boolean, screen: RefObject<HTMLElement | null>) {
  const quiz = recording?.quiz;
  useEffect(() => {
    if (!recording || !playing) return;
    const beat = nextBeat(recording.quiz);
    if (!beat) return;
    const id = setTimeout(() => {
      const root = screen.current;
      if (beat.act === 'again') return recording.restart();
      if (beat.act === 'choose') {
        press(root?.querySelectorAll('[role=radio]')[beat.index]);
        return recording.actions.select(beat.index);
      }
      press(root?.querySelector('[data-testid=landing-quiz-primary]'));
      recording.primary.activate();
    }, beat.after);
    return () => clearTimeout(id);
    // The recording's state object is new on every render; its quiz changes
    // only when it acts, and that render's actions are bound to it, so a
    // beat waits out its whole time however often the page re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz, playing, screen]);
}
