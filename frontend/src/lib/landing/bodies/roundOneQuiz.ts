/**
 * ROUND ONE'S QUIZ MODEL, KEPT ONLY SO THE PLAY AND STAGE REFERENCE BODIES
 * STILL COMPILE. Do not build on it: it does not do what the app does.
 *
 * The app grades each question as it is answered (POST /api/quiz/attempts/
 * {id}/answer) and moves mastery only when the whole quiz is submitted
 * (POST /api/quiz/submit); adaptive mode picks the difficulty mix once, up
 * front. This model moved mastery and stepped the difficulty on every
 * answer. The kit's quiz (kit/QuizFrame) runs on the honest model,
 * lib/landing/quizModel. Delete this file when play and stage stop
 * importing it.
 *
 * Original description follows.
 *
 * The landing quiz's fixture model: a short quiz on the thread concept,
 * Eigenvalues (./thread), that does what the page says a Sapling quiz does.
 * An answer moves the concept's mastery, and the next question meets the
 * student where they are:
 *
 *   - right: mastery rises by MASTERY_STEP and the next question is one
 *     level harder (Hard stays Hard);
 *   - wrong: mastery slips by MASTERY_SLIP and the next question is one level
 *     easier (Easy stays Easy). A wrong answer never steps the difficulty up.
 *
 * The tiers are the app's own (lib/graph/nodeStyle's `tierFor`, the
 * backend's thresholds), so the landing never invents a rule. The steps are
 * the fixture's: the app weighs real evidence, this moves by a fixed amount.
 * Pure functions only; the quiz frame renders, and the thread store carries
 * the mastery to the graph.
 */
import { TIER_LABEL, tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_START_MASTERY } from '../thread';

export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Medium', 'Hard'];

/** How far one answer moves the concept's mastery (0..1). */
export const MASTERY_STEP = 0.15;
export const MASTERY_SLIP = 0.05;
/** Questions in one run of the quiz. */
export const QUIZ_LENGTH = 3;

export interface QuizQuestion {
  id: string;
  difficulty: Difficulty;
  text: string;
  options: string[];
  correct: number;
  explanation: string;
}

/** Three questions at each level, so a run of three never repeats one. */
export const THREAD_QUESTIONS: readonly QuizQuestion[] = [
  { id: 'e1', difficulty: 'Easy', text: 'If A v = λ v for some non-zero v, what does λ tell you about what A does to v?',
    options: ['The angle that A rotates v through', 'The factor that A scales v by', 'The determinant of A', 'The rank of A'], correct: 1,
    explanation: 'λ is a pure scale factor along v. An eigenvector’s direction is unchanged by A; only its length is.' },
  { id: 'e2', difficulty: 'Easy', text: 'Which of these is an eigenvector of A = [[3, 0], [0, 5]]?',
    options: ['(1, 0)', '(1, 1)', '(1, −1)', '(2, 1)'], correct: 0,
    explanation: 'A(1, 0) = (3, 0) = 3 · (1, 0): A only stretches it, so it is an eigenvector with eigenvalue 3. A(1, 1) = (3, 5) points somewhere new.' },
  { id: 'e3', difficulty: 'Easy', text: 'What are the eigenvalues of a diagonal matrix?',
    options: ['Its diagonal entries', 'Its trace, repeated', 'Always 0 and 1', 'Its determinant, repeated'], correct: 0,
    explanation: 'A diagonal matrix stretches each axis by its own diagonal entry, so each axis is an eigenvector and the entries are the eigenvalues.' },
  { id: 'm1', difficulty: 'Medium', text: 'Which equation do you solve to find the eigenvalues of a square matrix A?',
    options: ['det(A − λI) = 0', 'A − λI = 0', 'det(A) = λ', 'A v = 0'], correct: 0,
    explanation: 'Non-zero solutions of (A − λI)v = 0 exist exactly when A − λI is singular, that is, when its determinant vanishes.' },
  { id: 'm2', difficulty: 'Medium', text: 'A 2×2 matrix has trace 7 and determinant 10. What are its eigenvalues?',
    options: ['2 and 5', '3 and 4', '1 and 10', '7 and 10'], correct: 0,
    explanation: 'The eigenvalues add up to the trace and multiply to the determinant: 2 + 5 = 7 and 2 · 5 = 10.' },
  { id: 'm3', difficulty: 'Medium', text: 'What are the eigenvalues of A = [[2, 1], [0, 3]]?',
    options: ['2 and 3', '2 and 1', '1 and 3', '5 and 6'], correct: 0,
    explanation: 'A triangular matrix’s eigenvalues are its diagonal entries: det(A − λI) = (2 − λ)(3 − λ).' },
  { id: 'h1', difficulty: 'Hard', text: 'A 3×3 matrix has eigenvalues 2, 2 and 5. What is det(A)?',
    options: ['9', '20', '4', 'Not determined by the eigenvalues'], correct: 1,
    explanation: 'The determinant is the product of the eigenvalues, counted with multiplicity: 2 · 2 · 5 = 20.' },
  { id: 'h2', difficulty: 'Hard', text: 'If λ is an eigenvalue of an invertible matrix A, which is an eigenvalue of A⁻¹?',
    options: ['−λ', 'λ²', '1/λ', 'λ'], correct: 2,
    explanation: 'Apply A⁻¹ to A v = λ v and divide by λ: A⁻¹ v = (1/λ) v, with the same eigenvector.' },
  { id: 'h3', difficulty: 'Hard', text: 'A has eigenvalue 3 with eigenvector v. What is A²v?',
    options: ['6v', '9v', '3v', 'v + 3'], correct: 1,
    explanation: 'Apply A twice: A²v = A(3v) = 3(Av) = 9v. A power of A raises the eigenvalue to the same power.' },
];

export interface QuizAnswer {
  correct: boolean;
  /** The concept's mastery before and after this answer (0..1). */
  before: number;
  after: number;
  tierBefore: MasteryTier;
  tierAfter: MasteryTier;
  /** The next question's level, or null after the last question. */
  next: Difficulty | null;
}

export interface QuizModel {
  conceptId: string;
  /** The concept's mastery now (0..1). */
  mastery: number;
  /** 0-based: which of the QUIZ_LENGTH questions is on screen. */
  step: number;
  question: QuizQuestion;
  asked: string[];
  /** Per question: right, wrong, or not answered yet. */
  outcomes: (boolean | null)[];
  /** The question on screen has been answered: what it did. */
  answer: QuizAnswer | null;
}

/** The level a quiz opens at for a concept at `mastery`. */
export function difficultyFor(mastery: number): Difficulty {
  const tier = tierFor(mastery);
  return tier === 'mastered' ? 'Hard' : tier === 'learning' ? 'Medium' : 'Easy';
}

/** One level harder after a right answer, one easier after a wrong one. */
export function nextDifficulty(current: Difficulty, correct: boolean): Difficulty {
  const at = DIFFICULTIES.indexOf(current) + (correct ? 1 : -1);
  return DIFFICULTIES[Math.min(DIFFICULTIES.length - 1, Math.max(0, at))];
}

/** The first question at `difficulty` not yet asked (the first one at that
 *  level if all have been). */
export function pickQuestion(difficulty: Difficulty, asked: readonly string[]): QuizQuestion {
  const level = THREAD_QUESTIONS.filter((q) => q.difficulty === difficulty);
  return level.find((q) => !asked.includes(q.id)) ?? level[0];
}

export function startQuiz(mastery = THREAD_START_MASTERY): QuizModel {
  const question = pickQuestion(difficultyFor(mastery), []);
  return {
    conceptId: THREAD_CONCEPT_ID,
    mastery,
    step: 0,
    question,
    asked: [question.id],
    outcomes: Array.from({ length: QUIZ_LENGTH }, () => null),
    answer: null,
  };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Marks the question on screen with option `choice`. A second answer to the
 *  same question changes nothing. */
export function submitAnswer(model: QuizModel, choice: number): QuizModel {
  if (model.answer) return model;
  const correct = choice === model.question.correct;
  const before = model.mastery;
  const after = round(Math.min(1, Math.max(0, before + (correct ? MASTERY_STEP : -MASTERY_SLIP))));
  const last = model.step >= QUIZ_LENGTH - 1;
  return {
    ...model,
    mastery: after,
    outcomes: model.outcomes.map((o, i) => (i === model.step ? correct : o)),
    answer: {
      correct, before, after, tierBefore: tierFor(before), tierAfter: tierFor(after),
      next: last ? null : nextDifficulty(model.question.difficulty, correct),
    },
  };
}

/** On to the next question, at the level the last answer chose. */
export function nextQuestion(model: QuizModel): QuizModel {
  if (!model.answer?.next) return model;
  const question = pickQuestion(model.answer.next, model.asked);
  return { ...model, step: model.step + 1, question, asked: [...model.asked, question.id], answer: null };
}

/** Every question has been answered. */
export const quizDone = (model: QuizModel) => model.answer !== null && model.answer.next === null;

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** The verdict's sentence: what the answer did to the concept, in words, so
 *  the change never rides on colour alone. */
export function verdictLine(answer: QuizAnswer, concept = THREAD_CONCEPT): string {
  const tier = TIER_LABEL[answer.tierAfter];
  const rank = (t: MasteryTier) => ['unexplored', 'struggling', 'learning', 'mastered'].indexOf(t);
  const moved = rank(answer.tierAfter) - rank(answer.tierBefore);
  const change =
    answer.after === answer.before ? `stays ${tier}`
      : moved > 0 ? `up to ${tier}`
        : moved < 0 ? `down to ${tier}`
          : `${answer.after > answer.before ? 'up' : 'down'}, still ${tier}`;
  const next = answer.next ? ` Next question: ${answer.next}.` : '';
  return `${concept}: ${change}, ${pct(answer.after)}.${next}`;
}
