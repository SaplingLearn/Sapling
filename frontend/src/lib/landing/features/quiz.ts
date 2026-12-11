/**
 * The Quizzes card's quiz (features/art/quiz): three questions on the thread
 * concept, Eigenvalues in MA 242, run the way the app runs a quiz. The
 * session is the app's own (lib/quiz/machine `reduce`, lib/quiz/types), and
 * this file stands in for the server's three quiz calls:
 *
 *   - generate: the questions come back at the levels the app's adaptive
 *     mode picks for a concept at Eigenvalues' 26% (quizModel
 *     `difficultyMix`: easy, easy, then medium), each grounded in the
 *     course's material, the second a typed number;
 *   - answer: each answer is graded as it is given, with its explanation;
 *   - submit: the set is scored by the app's own rule (bkt
 *     `masteryAfterSubmit`), the one moment the concept moves.
 *
 * The recorded student gets the first two right and misses the third, the
 * same run the loop follows (story RECORDED_OUTCOMES: 26% to 47%).
 *
 * Pure functions only; the card's recording renders and plays them.
 */
import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { difficultyMix, THREAD_QUESTIONS } from '@/lib/landing/quizModel';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { reduce, type QuizEvent } from '@/lib/quiz/machine';
import type { AnswerResult, QuestionType, QuizSession, SubmitResult, WireQuestion } from '@/lib/quiz/types';

/** One question with its key, and what the recorded student answers. */
export interface FeatureQuestion {
  id: number;
  type: Extract<QuestionType, 'multiple_choice' | 'numeric'>;
  question: string;
  /** Multiple choice: the options, the key and the option picked. */
  options: readonly string[];
  correct: number;
  picked: number;
  /** Numeric: the key and what is typed. */
  answer?: string;
  typed?: string;
  explanation: string;
}

const bank = (id: number) => {
  const q = THREAD_QUESTIONS.find((x) => x.id === id);
  if (!q) throw new Error(`The landing quiz bank has no question ${id}`);
  return q;
};

const scale = bank(1);
const traceAndDet = bank(5);

/** The three questions, in order. */
export const FEATURE_QUIZ: readonly FeatureQuestion[] = [
  { id: scale.id, type: 'multiple_choice', question: scale.question, options: scale.options, correct: scale.correct, picked: scale.correct, explanation: scale.explanation },
  {
    id: 101,
    type: 'numeric',
    question: 'A 2 × 2 matrix has eigenvalues 3 and 4. What is its determinant?',
    options: [],
    correct: -1,
    picked: -1,
    answer: '12',
    typed: '12',
    explanation: 'The determinant is the product of the eigenvalues: 3 · 4 = 12.',
  },
  // Missed: "3 and 4" add up to the trace but multiply to 12, not 10.
  { id: traceAndDet.id, type: 'multiple_choice', question: traceAndDet.question, options: traceAndDet.options, correct: traceAndDet.correct, picked: 1, explanation: traceAndDet.explanation },
];

const LETTERS = 'ABCDEF';
const LEVELS = difficultyMix(THREAD_START_MASTERY);

const wire = (q: FeatureQuestion, i: number): WireQuestion => ({
  id: q.id,
  type: q.type,
  question: q.question,
  options: q.options.map((text, j) => ({ label: LETTERS[j], text })),
  difficulty: LEVELS[i] ?? 'medium',
  concept_tested: THREAD_CONCEPT_ID,
  material_context: 'course_material',
});

const keyOf = (session: QuizSession, index = session.cursor) => FEATURE_QUIZ.find((q) => q.id === session.items[index]?.question.id);

/** Runs one of the app's own events. */
export const step = (session: QuizSession, event: QuizEvent): QuizSession => reduce(session, event);

/** The quiz as /generate hands it over: on its first question. */
export function startFeatureQuiz(): QuizSession {
  const questions = FEATURE_QUIZ.map(wire);
  const generating: QuizSession = {
    intent: 'practice',
    scope: { kind: 'concept', conceptId: THREAD_CONCEPT_ID },
    source: { kind: 'dashboard' },
    config: { count: questions.length, difficulty: 'adaptive', feedback: 'as-you-go', questionFormat: 'mixed' },
    conceptId: THREAD_CONCEPT_ID,
    courseId: THREAD_COURSE_ID,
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
  };
  return step(generating, {
    type: 'GENERATED',
    result: {
      quiz_id: 'landing-feature-quiz',
      questions,
      requested_difficulty: 'adaptive',
      resolved_difficulty: 'adaptive',
      requested_count: questions.length,
      delivered_count: questions.length,
    },
  });
}

/** The answer call's reply for the question on screen; null with no answer. */
export function gradeAnswer(session: QuizSession): AnswerResult | null {
  const item = session.items[session.cursor];
  const key = keyOf(session);
  if (!item || !key) return null;
  if (key.type === 'numeric') {
    const text = item.answerText?.trim() ?? '';
    if (!text) return null;
    return { question_index: session.cursor, question_id: key.id, is_correct: text === key.answer, correct_index: -1, correct_answer: key.answer, answer_text: text, explanation: key.explanation, next_question: null, recorded: true };
  }
  if (item.selectedIndex === null) return null;
  return { question_index: session.cursor, question_id: key.id, is_correct: item.selectedIndex === key.correct, correct_index: key.correct, correct_answer: null, explanation: key.explanation, next_question: null, recorded: true };
}

/** The submit call's reply: the score, and the concept's mastery before and
 *  after by the app's rule. */
export function scoreQuiz(session: QuizSession): SubmitResult {
  const outcomes = session.items.map((i) => i.verdict?.isCorrect === true);
  return {
    score: outcomes.filter(Boolean).length,
    total: session.items.length,
    mastery_before: THREAD_START_MASTERY,
    mastery_after: masteryAfterSubmit(THREAD_START_MASTERY, outcomes),
    results: session.items.map((item, i) => ({
      question_id: String(item.question.id),
      selected: item.answerText ?? (item.selectedIndex === null ? '' : LETTERS[item.selectedIndex]),
      correct: outcomes[i],
      correct_answer: item.verdict?.correctAnswer ?? LETTERS[item.verdict?.correctIndex ?? -1] ?? '',
      explanation: item.verdict?.explanation ?? '',
    })),
  };
}

/** The question on screen's key (what the recorded student answers). */
export const questionOnScreen = (session: QuizSession) => keyOf(session);
