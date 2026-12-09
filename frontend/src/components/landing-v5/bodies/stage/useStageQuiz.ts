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
 *
 * With `record: false` (the recorded quiz, below) it never writes the store:
 * its result is the recording's, and Grow already shows that one.
 *
 * useStageCheck is what Check shows: the recorded quiz playing itself
 * (./useQuizRecording) until the visitor takes theirs, then the visitor's.
 */
import { useEffect, useMemo, useState } from 'react';
import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { resetThreadMastery, setThreadMastery } from '@/lib/landing/thread';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { useLandingQuiz, type LandingQuizState } from '../../kit';

export function useStageQuiz(opening: number, { record = true }: { record?: boolean } = {}): LandingQuizState {
  const state = useLandingQuiz(opening, undefined, false);
  const { quiz } = state;
  const result = quiz.phase === 'results' ? quiz.result : null;
  const after = result ? masteryAfterSubmit(opening, result.results.map((r) => r.correct)) : null;
  // Once per submit (a new quiz has no result until it is submitted).
  useEffect(() => {
    if (record && after !== null) setThreadMastery(after);
  }, [record, after]);
  const scored = useMemo(() => (result && after !== null ? { ...quiz, result: { ...result, mastery_after: after } } : quiz), [quiz, result, after]);
  const restart = () => {
    if (record) setThreadMastery(opening);
    state.restart();
  };
  return { ...state, quiz: scored, restart };
}

export interface StageCheck {
  /** The visitor's quiz. */
  quiz: LandingQuizState;
  /** The recorded quiz, playing itself, until the visitor takes theirs;
   *  null from then on, and under reduced motion (the visitor's, still). */
  recording: LandingQuizState | null;
  /** Hands the visitor their own quiz (the recording stops for good). */
  take: () => void;
}

/** One for the page (Body): the pinned stage and the stacked page share it. */
export function useStageCheck(opening: number): StageCheck {
  const quiz = useStageQuiz(opening);
  const recorded = useStageQuiz(opening, { record: false });
  const still = usePrefersReducedMotion();
  const [taken, setTaken] = useState(false);
  // The store outlives the page (module state) but this quiz does not: leave
  // and come back, and Check starts a fresh quiz, so Grow must forget the old
  // result too.
  useEffect(() => resetThreadMastery, []);
  return { quiz, recording: taken || still ? null : recorded, take: () => setTaken(true) };
}
