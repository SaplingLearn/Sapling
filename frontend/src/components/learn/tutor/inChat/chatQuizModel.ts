// The quiz taken in the chat (the owner's "Tutor artifacts: what goes where",
// 2026-12-06): what it asks, how its turns read and what its summary says,
// kept pure so it tests without rendering. ChatQuiz runs it on the quiz's own
// session (lib/quiz/useQuizSession), so every answer is graded and saved the
// way /quiz grades and saves it.
import { plural } from "@/lib/plural";
import type { QuizItem, SubmitResult } from "@/lib/quiz/types";
import { isWrittenType } from "@/lib/quiz/types";
import { correctOption, kitKindOf } from "@/components/quiz/question/questionView";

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

/** "A, B and C". */
const inWords = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** A practice-exam session's greeting, in place of the check-in's (the exam
 *  stands in for it): what it covers, and that it is marked at the end. */
export function examGreeting(conceptIds: readonly string[], names: ReadonlyMap<string, string>, questions = CHAT_QUIZ_MAX): string {
  const { concepts, perConcept } = examPlan(conceptIds, questions);
  const named = concepts.map((id) => names.get(id) ?? "").filter(Boolean);
  const total = concepts.length * perConcept;
  const on = named.length === concepts.length && named.length > 0 ? ` on ${inWords(named)}` : "";
  return `This session is your practice exam: ${plural(total, "question")}${on}. Answer each one; you'll see how you did at the end.`;
}

/** A question is answered in the composer: a written one with no kit of its
 *  own (a kit, like a multiple-choice question, is answered on the turn). */
export function typedInComposer(item: QuizItem | undefined): boolean {
  if (!item || !isWrittenType(item.question.type)) return false;
  return item.question.type !== "short_answer" || kitKindOf(item.question.interaction) === null;
}

/** The verdict as the check's quiet lines (verdict/VerdictCard.tsx's
 *  `Verdict`): "Right" or "Not quite", then the muted lines under it. A
 *  multiple-choice record marks the right row itself, so only a written
 *  question's miss says the expected answer; the explanation follows. */
export function verdictLines(item: QuizItem): { correct: boolean; notes: string[] } | null {
  const v = item.verdict;
  if (!v) return null;
  const notes: string[] = [];
  if (!v.isCorrect && v.correctAnswer && !correctOption(v, item.question.options)) notes.push(`The expected answer is ${fullStop(v.correctAnswer)}`);
  if (v.explanation) notes.push(v.explanation);
  return { correct: v.isCorrect, notes };
}

const fullStop = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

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
