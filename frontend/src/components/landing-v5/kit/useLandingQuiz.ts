'use client';

/**
 * The quiz frame's state: a quiz on the fixture model (lib/landing/
 * quizModel, the app's own session machine with a stand-in server) and the
 * question screen's one footer button, worked out by the screen's own rule
 * (questionView `primaryButton`): Submit grades the question on screen,
 * Next moves on, See results submits the quiz. Only that last press moves
 * the concept's mastery, and only then is it written to the thread store,
 * so the graph above shows it too. Start again opens a new quiz at the
 * mastery the frame opened with.
 */
import { useState } from 'react';
import { everyAnswered, itemView, primaryButton, verdictShown } from '@/components/quiz/question/questionView';
import type { Primary } from '@/components/quiz/question/questionView';
import {
  answerQuestion, goToQuestion, nextQuestion, select, startQuiz, submitQuiz, type LandingQuiz,
} from '@/lib/landing/quizModel';
import type { QuizActions } from '@/lib/quiz/useQuizSession';
import { setThreadMastery } from '@/lib/landing/thread';

const idle = () => {};

export interface QuizResultEvent {
  before: number;
  after: number;
  score: number;
  total: number;
}

export interface LandingQuizState {
  quiz: LandingQuiz;
  /** The app's actions, for its pieces (select and the pager); the rest
   *  need a signed-in student and do nothing here. */
  actions: QuizActions;
  /** The footer button, bound. */
  primary: Primary;
  /** Back to a new quiz at the opening mastery (the store too). */
  restart: () => void;
}

export function useLandingQuiz(opening: number, onResult?: (r: QuizResultEvent) => void, writeStore = true): LandingQuizState {
  const [quiz, setQuiz] = useState<LandingQuiz>(() => startQuiz(opening));
  const view = itemView(quiz.items[quiz.cursor]);
  const showVerdict = verdictShown(quiz, view.item);

  // Event handlers work from the quiz on screen (never inside a state
  // updater, which may run twice): "See results" writes the store once.
  const advance = (from: LandingQuiz) => {
    const next = nextQuestion(from);
    if (next.phase !== 'submitting') return next;
    // "See results": the submit call, the one moment mastery moves.
    const done = submitQuiz(next);
    const r = done.result;
    if (r) {
      if (writeStore) setThreadMastery(r.mastery_after);
      onResult?.({ before: r.mastery_before, after: r.mastery_after, score: r.score, total: r.total });
    }
    return done;
  };

  const button = primaryButton({ phase: quiz.phase, showVerdict, allAnswered: everyAnswered(quiz.items), busy: false, hasAnswer: view.hasAnswer });
  const activate = () => {
    if (!button.enabled) return;
    if (button.action === 'submit') setQuiz(answerQuestion(quiz));
    else if (button.action === 'next') setQuiz(advance(quiz));
  };

  const actions: QuizActions = {
    configure: idle, setConfig: idle, start: idle, finish: idle, requestLeave: idle, cancelLeave: idle, confirmLeave: idle,
    resume: idle, practiseMissed: idle, nextInQueue: idle, exit: idle, cancel: idle, flag: idle, dismissError: idle, retry: idle,
    select: (index) => setQuiz(select(quiz, index)),
    goTo: (index) => setQuiz(goToQuestion(quiz, index)),
    submitAnswer: () => setQuiz(answerQuestion(quiz)),
    next: () => setQuiz(advance(quiz)),
  };

  const restart = () => {
    if (writeStore) setThreadMastery(opening);
    setQuiz(startQuiz(opening));
  };

  return { quiz, actions, primary: { ...button, activate }, restart };
}
