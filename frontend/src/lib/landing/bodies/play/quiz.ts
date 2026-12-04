/**
 * The landing quiz model (lib/landing/quizModel) for any concept the 'play'
 * workspace can quiz, not only the thread's. The rules are quizModel's own,
 * reused: a right answer raises mastery by MASTERY_STEP and the next
 * question is one level harder; a wrong one lowers it by MASTERY_SLIP and
 * the next is one level easier, never harder. Only the question bank and
 * the concept's id differ.
 */
import {
  QUIZ_LENGTH,
  difficultyFor,
  type Difficulty,
  type QuizModel,
  type QuizQuestion,
} from '../roundOneQuiz';
import type { PlayConcept } from './concepts';

export { quizDone, submitAnswer, verdictLine } from '../roundOneQuiz';

/** The first question at `difficulty` not yet asked (the first one at that
 *  level if all have been). */
export function pickFrom(bank: readonly QuizQuestion[], difficulty: Difficulty, asked: readonly string[]): QuizQuestion {
  const level = bank.filter((q) => q.difficulty === difficulty);
  const pick = level.find((q) => !asked.includes(q.id)) ?? level[0];
  if (!pick) throw new Error(`No ${difficulty} question in the bank`);
  return pick;
}

/** A fresh run on `concept`, opening at the level its mastery calls for. */
export function startConceptQuiz(concept: PlayConcept, mastery = concept.startMastery): QuizModel {
  const question = pickFrom(concept.questions, difficultyFor(mastery), []);
  return {
    conceptId: concept.id,
    mastery,
    step: 0,
    question,
    asked: [question.id],
    outcomes: Array.from({ length: QUIZ_LENGTH }, () => null),
    answer: null,
  };
}

/** On to the next question, at the level the last answer chose. */
export function nextConceptQuestion(concept: PlayConcept, model: QuizModel): QuizModel {
  if (!model.answer?.next) return model;
  const question = pickFrom(concept.questions, model.answer.next, model.asked);
  return { ...model, step: model.step + 1, question, asked: [...model.asked, question.id], answer: null };
}
