'use client';

/**
 * The Quizzes card's quiz state: the app's own session (lib/quiz/machine) on
 * the card's fixture stand-in server (lib/landing/features/quiz), with the
 * actions the app's question and results screens call. An answer is graded
 * the moment it is submitted; "See results" leaves the quiz scoring until
 * the recording's `score` step lands the submit, so the screen's own
 * "Scoring…" shows for a beat.
 *
 * The recording's own steps (`act`): `key` types the next character of the
 * answer on screen into its field, `score` lands the submit. Nothing here
 * writes anywhere: the state is the card's, and a new take starts it over.
 */
import { useCallback, useMemo, useState } from 'react';
import { gradeAnswer, questionOnScreen, scoreQuiz, startFeatureQuiz, step } from '@/lib/landing/features/quiz';
import type { QuizActions } from '@/lib/quiz/useQuizSession';
import type { QuizSession } from '@/lib/quiz/types';

const idle = () => {};

/** One press of the recorded student's keyboard on `session`: the next
 *  character of their answer, or nothing. */
export function typeNext(session: QuizSession): QuizSession {
  const key = questionOnScreen(session);
  const typed = key?.typed;
  const now = session.items[session.cursor]?.answerText ?? '';
  if (!typed || now.length >= typed.length) return session;
  return step(session, { type: 'WRITE', text: typed.slice(0, now.length + 1) });
}

/** The answer on screen, graded (the answer call). */
export function submitAnswer(session: QuizSession): QuizSession {
  const graded = gradeAnswer(session);
  return graded ? step(step(session, { type: 'SUBMIT_ANSWER' }), { type: 'ANSWER_RECORDED', result: graded }) : session;
}

/** The submit call landing, once "See results" has the quiz scoring. */
export function landSubmit(session: QuizSession): QuizSession {
  return session.phase === 'submitting' ? step(session, { type: 'SUBMITTED', result: scoreQuiz(session), xp: null }) : session;
}

export interface FeatureQuiz {
  session: QuizSession;
  actions: QuizActions;
  /** A recording step by name (`key`, `score`). */
  act: (name: string) => void;
  /** Back to the first question, unanswered. */
  restart: () => void;
}

export function useFeatureQuiz(): FeatureQuiz {
  const [session, setSession] = useState<QuizSession>(startFeatureQuiz);
  const actions = useMemo<QuizActions>(
    () => ({
      configure: idle, setConfig: idle, start: idle, finish: idle, requestLeave: idle, cancelLeave: idle, confirmLeave: idle,
      resume: idle, practiseMissed: idle, nextInQueue: idle, exit: idle, cancel: idle, flag: idle, dismissError: idle, retry: idle,
      select: (index) => setSession((s) => step(s, { type: 'SELECT', index })),
      write: (text) => setSession((s) => step(s, { type: 'WRITE', text })),
      setConfidence: (level) => setSession((s) => step(s, { type: 'CONFIDENCE', level })),
      submitAnswer: () => setSession(submitAnswer),
      next: () => setSession((s) => step(s, { type: 'NEXT' })),
      goTo: (index) => setSession((s) => step(s, { type: 'GO_TO', index })),
    }),
    [],
  );
  const act = useCallback((name: string) => {
    if (name === 'key') setSession(typeNext);
    else if (name === 'score') setSession(landSubmit);
  }, []);
  const restart = useCallback(() => setSession(startFeatureQuiz()), []);
  return { session, actions, act, restart };
}
