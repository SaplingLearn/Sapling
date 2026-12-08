'use client';

/**
 * The stage's quiz: the kit's quiz state (kit/useLandingQuiz: the app's own
 * session machine on the fixture stand-in server), scored by the app's own
 * rule (lib/landing/bodies/stage/bkt). The kit moves the concept by its
 * fixture rule (a flat step up per right answer, a smaller one down per
 * wrong one), which shows a quiz mostly missed as a rise where the app
 * lowers the concept. So the stage asks the kit not to write the thread
 * store, scores the submitted outcomes itself, in question order as the
 * backend folds them, and the results screen, the store and so Grow all read
 * that one number. Start again puts the store back where the quiz opened.
 */
import { useEffect, useMemo } from 'react';
import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { setThreadMastery } from '@/lib/landing/thread';
import { useLandingQuiz, type LandingQuizState } from '../../kit';

export function useStageQuiz(opening: number): LandingQuizState {
  const state = useLandingQuiz(opening, undefined, false);
  const { quiz } = state;
  const result = quiz.phase === 'results' ? quiz.result : null;
  const after = result ? masteryAfterSubmit(opening, result.results.map((r) => r.correct)) : null;
  // Once per submit (a new quiz has no result until it is submitted).
  useEffect(() => {
    if (after !== null) setThreadMastery(after);
  }, [after]);
  const scored = useMemo(() => (result && after !== null ? { ...quiz, result: { ...result, mastery_after: after } } : quiz), [quiz, result, after]);
  const restart = () => {
    setThreadMastery(opening);
    state.restart();
  };
  return { ...state, quiz: scored, restart };
}
