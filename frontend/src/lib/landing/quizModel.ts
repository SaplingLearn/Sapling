/**
 * The landing quiz, run the way the app runs a quiz: the app's own session
 * and state machine (lib/quiz/machine `reduce`, lib/quiz/types), with this
 * file standing in for the server's three quiz calls on a fixture bank of
 * questions about the thread concept, Eigenvalues (./thread).
 *
 *   - generate (POST /api/quiz/generate): adaptive mode picks the quiz's
 *     difficulty mix once, up front, from the concept's mastery, and the
 *     questions are all chosen then. An answer never changes the questions
 *     after it.
 *   - answer (POST /api/quiz/attempts/{id}/answer): each answer is graded
 *     as it is given, with the question's own explanation. Mastery does not
 *     move.
 *   - submit (POST /api/quiz/submit): the whole set is scored and the
 *     concept's mastery moves, once. Only here.
 *
 * The tiers are the app's (lib/graph/nodeStyle `tierFor`, the backend's
 * thresholds). The amounts are the fixture's: the app weighs real evidence,
 * this moves by MASTERY_STEP per right answer and MASTERY_SLIP per wrong one.
 * The stems are plain text, as the question screen sets them (it does not
 * typeset maths in a multiple-choice stem), so a matrix is said in words.
 * Pure functions only; the kit's QuizFrame renders.
 */
import { tierFor } from '@/lib/graph/nodeStyle';
import { canSubmitAnswer, reduce, type QuizEvent } from '@/lib/quiz/machine';
import type { AnswerResult, GenerateResult, QuizSession, SubmitResult, WireQuestion } from '@/lib/quiz/types';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, THREAD_START_MASTERY } from './thread';

/** The question's own level, as the wire spells it (the badge sentence-cases it). */
export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/** Questions in one quiz. */
export const QUIZ_LENGTH = 3;
/** What a submitted quiz does to the concept (0..1), per right and per wrong answer. */
export const MASTERY_STEP = 0.15;
export const MASTERY_SLIP = 0.05;

/** A question with its key: the server's view. The page only ever sees the
 *  keyless wire form (WireQuestion) until an answer is graded. */
export interface QuizQuestion {
  id: number;
  difficulty: Difficulty;
  question: string;
  options: string[];
  correct: number;
  explanation: string;
}

/** Three questions at each level, so a quiz never asks one twice. */
export const THREAD_QUESTIONS: readonly QuizQuestion[] = [
  { id: 1, difficulty: 'easy', question: 'If Av = λv for some non-zero v, what does λ tell you about what A does to v?',
    options: ['The angle that A rotates v through', 'The factor that A scales v by', 'The determinant of A', 'The rank of A'], correct: 1,
    explanation: 'λ is a pure scale factor along v. An eigenvector’s direction is unchanged by A; only its length is.' },
  { id: 2, difficulty: 'easy', question: 'A is the diagonal matrix with 3 and 5 on its diagonal. Which of these is an eigenvector of A?',
    options: ['(1, 0)', '(1, 1)', '(1, −1)', '(2, 1)'], correct: 0,
    explanation: 'A(1, 0) = (3, 0) = 3 · (1, 0): A only stretches it, so it is an eigenvector with eigenvalue 3. A(1, 1) = (3, 5) points somewhere new.' },
  { id: 3, difficulty: 'easy', question: 'What are the eigenvalues of a diagonal matrix?',
    options: ['Its diagonal entries', 'Its trace, repeated', 'Always 0 and 1', 'Its determinant, repeated'], correct: 0,
    explanation: 'A diagonal matrix stretches each axis by its own diagonal entry, so each axis is an eigenvector and the entries are the eigenvalues.' },
  { id: 4, difficulty: 'medium', question: 'Which equation do you solve to find the eigenvalues of a square matrix A?',
    options: ['det(A − λI) = 0', 'A − λI = 0', 'det(A) = λ', 'Av = 0'], correct: 0,
    explanation: 'Non-zero solutions of (A − λI)v = 0 exist exactly when A − λI is singular, that is, when its determinant vanishes.' },
  { id: 5, difficulty: 'medium', question: 'A 2 × 2 matrix has trace 7 and determinant 10. What are its eigenvalues?',
    options: ['2 and 5', '3 and 4', '1 and 10', '7 and 10'], correct: 0,
    explanation: 'The eigenvalues add up to the trace and multiply to the determinant: 2 + 5 = 7 and 2 · 5 = 10.' },
  { id: 6, difficulty: 'medium', question: 'A is upper triangular, with rows (2, 1) and (0, 3). What are its eigenvalues?',
    options: ['2 and 3', '2 and 1', '1 and 3', '5 and 6'], correct: 0,
    explanation: 'A triangular matrix’s eigenvalues are its diagonal entries: det(A − λI) = (2 − λ)(3 − λ).' },
  { id: 7, difficulty: 'hard', question: 'A 3 × 3 matrix has eigenvalues 2, 2 and 5. What is det(A)?',
    options: ['9', '20', '4', 'Not determined by the eigenvalues'], correct: 1,
    explanation: 'The determinant is the product of the eigenvalues, counted with multiplicity: 2 · 2 · 5 = 20.' },
  { id: 8, difficulty: 'hard', question: 'If λ is an eigenvalue of an invertible matrix A, which is an eigenvalue of A⁻¹?',
    options: ['−λ', 'λ²', '1/λ', 'λ'], correct: 2,
    explanation: 'Apply A⁻¹ to Av = λv and divide by λ: A⁻¹v = (1/λ)v, with the same eigenvector.' },
  { id: 9, difficulty: 'hard', question: 'A has eigenvalue 3 with eigenvector v. What is A²v?',
    options: ['6v', '9v', '3v', 'v + 3'], correct: 1,
    explanation: 'Apply A twice: A²v = A(3v) = 3(Av) = 9v. A power of A raises the eigenvalue to the same power.' },
];

/** A quiz on the page: the app's session, plus what only the server knows
 *  (the bank with its keys) and the concept's mastery as the quiz began. */
export interface LandingQuiz extends QuizSession {
  bank: readonly QuizQuestion[];
  masteryBefore: number;
}

const LETTERS = 'ABCDEF';

/** The mix adaptive mode picks for a concept at `mastery`, once, before the
 *  first question: easier where the concept is weak, harder where it is
 *  strong. Never changed by an answer. */
export function difficultyMix(mastery: number): Difficulty[] {
  const tier = tierFor(mastery);
  if (tier === 'mastered') return ['medium', 'hard', 'hard'];
  if (tier === 'learning') return ['easy', 'medium', 'hard'];
  return ['easy', 'easy', 'medium'];
}

/** The questions for that mix, in order: the first unused one at each level. */
export function pickQuestions(mastery: number, bank: readonly QuizQuestion[] = THREAD_QUESTIONS): QuizQuestion[] {
  const picked: QuizQuestion[] = [];
  for (const level of difficultyMix(mastery)) {
    const next = bank.find((q) => q.difficulty === level && !picked.includes(q));
    if (next) picked.push(next);
  }
  return picked;
}

const wire = (q: QuizQuestion): WireQuestion => ({
  id: q.id,
  type: 'multiple_choice',
  question: q.question,
  options: q.options.map((text, i) => ({ label: LETTERS[i], text })),
  difficulty: q.difficulty,
  concept_tested: THREAD_CONCEPT_ID,
});

/** Runs one of the app's own events, keeping what only the server knows. */
function step(quiz: LandingQuiz, event: QuizEvent): LandingQuiz {
  const next = reduce(quiz, event);
  return next === quiz ? quiz : { ...next, bank: quiz.bank, masteryBefore: quiz.masteryBefore };
}

export interface StartOptions {
  bank?: readonly QuizQuestion[];
  conceptId?: string;
  courseId?: string;
}

/** A new quiz on a concept at `mastery`: generated, on its first question. */
export function startQuiz(mastery = THREAD_START_MASTERY, { bank = THREAD_QUESTIONS, conceptId = THREAD_CONCEPT_ID, courseId = THREAD_COURSE_ID }: StartOptions = {}): LandingQuiz {
  const questions = pickQuestions(mastery, bank).map(wire);
  const generated: GenerateResult = {
    quiz_id: `landing-${conceptId}`,
    questions,
    requested_difficulty: 'adaptive',
    resolved_difficulty: 'adaptive',
    requested_count: QUIZ_LENGTH,
    delivered_count: questions.length,
  };
  const session: LandingQuiz = {
    intent: 'practice',
    scope: { kind: 'concept', conceptId },
    source: { kind: 'link' },
    config: { count: QUIZ_LENGTH, difficulty: 'adaptive', feedback: 'as-you-go', questionFormat: 'multiple_choice' },
    conceptId,
    courseId,
    attemptId: null,
    items: [],
    cursor: 0,
    queueIndex: 0,
    phase: 'generating',
    error: null,
    result: null,
    xp: null,
    deliveredShort: false,
    sourceAttemptId: null,
    reserved: null,
    prereq: null,
    bank,
    masteryBefore: mastery,
  };
  return step(session, { type: 'GENERATED', result: generated });
}

/** The question on screen, with its key. */
export function keyFor(quiz: LandingQuiz, index = quiz.cursor): QuizQuestion | undefined {
  const id = quiz.items[index]?.question.id;
  return quiz.bank.find((q) => q.id === id);
}

/** Picks option `index` on the question on screen. */
export const select = (quiz: LandingQuiz, index: number) => step(quiz, { type: 'SELECT', index });

/** The answer call's reply for the question on screen. */
export function gradeAnswer(quiz: LandingQuiz): AnswerResult | null {
  const item = quiz.items[quiz.cursor];
  const key = keyFor(quiz);
  if (!item || !key || item.selectedIndex === null) return null;
  return {
    question_index: quiz.cursor,
    question_id: key.id,
    is_correct: item.selectedIndex === key.correct,
    correct_index: key.correct,
    correct_answer: null,
    explanation: key.explanation,
    next_question: null,
    recorded: true,
  };
}

/** Sends the chosen option: graded on the spot, mastery untouched. */
export function answerQuestion(quiz: LandingQuiz): LandingQuiz {
  if (!canSubmitAnswer(quiz)) return quiz;
  const result = gradeAnswer(quiz);
  return result ? step(quiz, { type: 'ANSWER_RECORDED', result }) : quiz;
}

/** On to the next question still unanswered; once there is none, the quiz
 *  is ready to submit (phase `submitting`, the "See results" press). */
export const nextQuestion = (quiz: LandingQuiz) => step(quiz, { type: 'NEXT' });

/** Opens question `index` (the pager). */
export const goToQuestion = (quiz: LandingQuiz, index: number) => step(quiz, { type: 'GO_TO', index });

/** Every question has its verdict. */
export const allAnswered = (quiz: LandingQuiz) => quiz.items.length > 0 && quiz.items.every((i) => i.verdict !== null);

const round = (v: number) => Math.round(v * 100) / 100;

/** The concept's mastery once a quiz with these outcomes is submitted. */
export function masteryAfterQuiz(before: number, outcomes: readonly boolean[]): number {
  const right = outcomes.filter(Boolean).length;
  const wrong = outcomes.length - right;
  return round(Math.min(1, Math.max(0, before + right * MASTERY_STEP - wrong * MASTERY_SLIP)));
}

/** The submit call's reply: the score, and the concept's mastery before and
 *  after. */
export function scoreQuiz(quiz: LandingQuiz): SubmitResult {
  const outcomes = quiz.items.map((i) => i.verdict?.isCorrect === true);
  const label = (i: number | null) => (i === null || i < 0 ? '' : LETTERS[i]);
  return {
    score: outcomes.filter(Boolean).length,
    total: quiz.items.length,
    mastery_before: quiz.masteryBefore,
    mastery_after: masteryAfterQuiz(quiz.masteryBefore, outcomes),
    results: quiz.items.map((item, i) => ({
      question_id: String(item.question.id),
      selected: label(item.selectedIndex),
      correct: outcomes[i],
      correct_answer: label(item.verdict?.correctIndex ?? null),
      explanation: item.verdict?.explanation ?? '',
    })),
  };
}

/** Submits the whole quiz: the one moment the concept's mastery moves. */
export function submitQuiz(quiz: LandingQuiz): LandingQuiz {
  if (!allAnswered(quiz)) return quiz;
  const ready = quiz.phase === 'submitting' ? quiz : step(quiz, { type: 'FINISH' });
  return step(ready, { type: 'SUBMITTED', result: scoreQuiz(ready), xp: null });
}
