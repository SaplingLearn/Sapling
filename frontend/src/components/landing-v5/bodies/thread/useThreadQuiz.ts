'use client';

/**
 * The Thread quiz's state: the kit's useLandingQuiz, held to the app's own
 * mastery amounts (lib/landing/bodies/thread/quiz). The fixture model runs
 * the quiz (the app's session machine, a stand-in server) on the Thread
 * bank, keys spread; the question screen's one footer button follows the
 * screen's own rule (questionView `primaryButton`): Submit grades the
 * question on screen, Next moves on, See results submits the quiz. Only that
 * last press moves the concept, by +0.03 a right answer and −0.02 a wrong
 * one as the backend does, and only then is it written to the thread store,
 * so both graphs show it. Start again opens a new quiz where the page opened.
 *
 * Kit workaround: once the kit's model uses the app's amounts (kitIssues),
 * this goes and the Thread quiz is the kit's QuizFrame again.
 */
import { useState } from 'react';
import { everyAnswered, itemView, primaryButton, verdictShown } from '@/components/quiz/question/questionView';
import type { Primary } from '@/components/quiz/question/QuizQuestion';
import { THREAD_BANK, withAppMastery } from '@/lib/landing/bodies/thread/quiz';
import { answerQuestion, goToQuestion, nextQuestion, select, startQuiz, submitQuiz, type LandingQuiz } from '@/lib/landing/quizModel';
import { setThreadMastery } from '@/lib/landing/thread';
import type { QuizActions } from '@/lib/quiz/useQuizSession';

const idle = () => {};

export interface ThreadQuizState {
  quiz: LandingQuiz;
  /** The app's actions, for its pieces (select and the pager); the rest
   *  need a signed-in student and do nothing here. */
  actions: QuizActions;
  /** The footer button, bound. */
  primary: Primary;
  /** A new quiz at the opening mastery (the store too). */
  restart: () => void;
}

const open = (mastery: number) => startQuiz(mastery, { bank: THREAD_BANK });

export function useThreadQuiz(opening: number): ThreadQuizState {
  const [quiz, setQuiz] = useState<LandingQuiz>(() => open(opening));
  const view = itemView(quiz.items[quiz.cursor]);
  const showVerdict = verdictShown(quiz, view.item);

  // Worked from the quiz on screen, never inside a state updater (which may
  // run twice): "See results" writes the store once.
  const advance = (from: LandingQuiz) => {
    const next = nextQuestion(from);
    if (next.phase !== 'submitting') return next;
    const done = withAppMastery(submitQuiz(next));
    if (done.result) setThreadMastery(done.result.mastery_after);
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
    setThreadMastery(opening);
    setQuiz(open(opening));
  };

  return { quiz, actions, primary: { ...button, activate }, restart };
}
