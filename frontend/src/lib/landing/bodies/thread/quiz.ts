/**
 * The Thread body's quiz, held to the app's own numbers (bodies/thread/
 * ThreadQuiz). It runs on the landing's fixture model (lib/landing/
 * quizModel: the app's session machine with a stand-in server), with two
 * corrections that model does not make yet:
 *
 *   - What a submitted quiz does to the concept is the backend's: +0.03 per
 *     right answer and −0.02 per wrong one, once, on submit (backend/
 *     services/quiz/config.py `mastery_after`; a test reads the two amounts
 *     there). The fixture model moves five times as fast, which would take
 *     Eigenvalues from struggling to mastered in one three-question quiz,
 *     something the app never does.
 *   - The keys are spread over A to D, so a visitor who always picks the
 *     same letter does not pass.
 *
 * Eigenvalues opens at 42% on this page (still struggling; learning starts
 * at 45%), so the app's amounts can move it a tier in one quiz: 3 of 3 →
 * 51% and 2 of 3 → 46% (learning), 1 of 3 → 41% and 0 of 3 → 36% (still
 * struggling).
 */
import { THREAD_QUESTIONS, type LandingQuiz, type QuizQuestion } from '@/lib/landing/quizModel';

/** Per right answer and per wrong one, applied once when the quiz is submitted. */
export const DELTA_PER_CORRECT = 0.03;
export const DELTA_PER_WRONG = 0.02;

/** Eigenvalues as the Thread page opens: struggling, three points under the
 *  learning line. */
export const THREAD_OPENING = 0.42;

const round = (v: number) => Math.round(v * 100) / 100;

/** The concept's mastery after a submitted quiz with `score` of `total` right. */
export function masteryAfter(before: number, score: number, total: number): number {
  const wrong = Math.max(0, total - score);
  return round(Math.min(1, Math.max(0, before + score * DELTA_PER_CORRECT - wrong * DELTA_PER_WRONG)));
}

/** A submitted quiz with its mastery moved by the app's amounts. */
export function withAppMastery(quiz: LandingQuiz): LandingQuiz {
  const r = quiz.result;
  if (!r) return quiz;
  return { ...quiz, result: { ...r, mastery_after: masteryAfter(r.mastery_before, r.score, r.total) } };
}

/** `q` with its right option at `at` (swapped with the one there). */
function keyedAt(q: QuizQuestion, at: number): QuizQuestion {
  if (q.correct === at) return q;
  const options = [...q.options];
  [options[q.correct], options[at]] = [options[at], options[q.correct]];
  return { ...q, options, correct: at };
}

/** Where each question's key sits (0 = A): two or three of each letter,
 *  and no letter twice in any of the three mixes adaptive mode can pick. */
const KEY_AT: Readonly<Record<number, number>> = { 1: 1, 2: 3, 3: 0, 4: 2, 5: 1, 6: 3, 7: 0, 8: 3, 9: 2 };

/** The fixture's nine questions with their keys spread. */
export const THREAD_BANK: readonly QuizQuestion[] = THREAD_QUESTIONS.map((q) => keyedAt(q, KEY_AT[q.id] ?? q.correct));
