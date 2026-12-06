// The quiz taken in the chat (the owner's "Tutor artifacts: what goes where",
// 2026-12-06): what it asks, how its turns read and what its summary says,
// kept pure so it tests without rendering. ChatQuiz runs it on the quiz's own
// session (lib/quiz/useQuizSession), so every answer is graded and saved the
// way /quiz grades and saves it.
import { plural } from "@/lib/plural";
import type { QuizItem, SubmitResult } from "@/lib/quiz/types";
import { isWrittenType } from "@/lib/quiz/types";
import { correctOption, kitKindOf, missLine } from "@/components/quiz/question/questionView";
import { VERDICT_V2_COPY } from "../../verdict/VerdictCard";

/** A quiz in the chat asks at most this many questions (longer ones are the panel's practice set). */
export const CHAT_QUIZ_MAX = 5;

/** `practice`: a practice set the student asked for, each answer marked as it
 *  is given. `exam`: a plan's practice exam, no hints, marked at the end. */
export type ChatQuizMode = "practice" | "exam";

export const CHAT_QUIZ_COPY = {
  label: { practice: "Quiz", exam: "Practice exam" } as Record<ChatQuizMode, string>,
  writing: (concept: string) => `Writing your questions${concept ? ` on ${concept}` : ""}…`,
  writingExam: "Writing your practice exam…",
  count: (n: number, of: number) => `${n} of ${of}`,
  answered: "Answered",
  placeholder: "Type your answer…",
  start: "Start the quiz",
  ready: (n: number, concept: string) => `${plural(n, "question")} on ${concept}, whenever you're ready.`,
  score: (right: number, total: number) => `You got ${right} of ${total} right.`,
  examScore: (right: number, total: number) => `Practice exam done: ${right} of ${total} right.`,
  perConcept: (name: string, right: number, total: number) => `${name}: ${right} of ${total}`,
  review: "Review in Quiz",
  failed: "Couldn't write the questions just now.",
  retry: "Try again",
} as const;

/** How the exam's questions are spread over its concepts: one quiz per
 *  concept, in plan order, the same number of questions each, at most
 *  `questions` in all (and at least one per concept, the concepts capped at
 *  `questions`). */
export function examPlan(conceptIds: readonly string[], questions = CHAT_QUIZ_MAX): { concepts: string[]; perConcept: number } {
  const concepts = [...new Set(conceptIds)].slice(0, Math.max(1, questions));
  return { concepts, perConcept: concepts.length ? Math.max(1, Math.floor(questions / concepts.length)) : 0 };
}

/** A question is answered in the composer: a written one with no kit of its
 *  own (a kit, like a multiple-choice question, is answered on the turn). */
export function typedInComposer(item: QuizItem | undefined): boolean {
  if (!item || !isWrittenType(item.question.type)) return false;
  return item.question.type !== "short_answer" || kitKindOf(item.question.interaction) === null;
}

/** The verdict as quiet lines: "Right", or the quiz's own miss line ("Not
 *  quite — the answer is B.", the row marked on the record), and its
 *  explanation under it. */
export function verdictLines(item: QuizItem): { title: string; why: string | null } | null {
  const v = item.verdict;
  if (!v) return null;
  if (v.isCorrect) return { title: VERDICT_V2_COPY.correct, why: v.explanation || null };
  return { title: missLine(v.correctAnswer, correctOption(v, item.question.options)?.label), why: v.explanation || null };
}

/** What the student answered, as the record shows it under a written question. */
export function writtenAnswerOf(item: QuizItem): string | null {
  if (!isWrittenType(item.question.type) || kitKindOf(item.question.interaction) !== null) return null;
  return item.answerText?.trim() || null;
}

/** One finished quiz of the run (an exam has one per concept). */
export type ChatQuizRun = { conceptId: string; name: string; attemptId: string | null; items: QuizItem[]; result: SubmitResult };

/** The summary turn's lines: the score, and an exam's per concept. */
export function summaryLines(mode: ChatQuizMode, runs: readonly ChatQuizRun[]): string[] {
  const right = runs.reduce((s, r) => s + r.result.score, 0);
  const total = runs.reduce((s, r) => s + r.result.total, 0);
  if (mode === "practice") return [CHAT_QUIZ_COPY.score(right, total)];
  return [CHAT_QUIZ_COPY.examScore(right, total),
    ...(runs.length > 1 ? runs.map((r) => CHAT_QUIZ_COPY.perConcept(r.name, r.result.score, r.result.total)) : [])];
}
