/**
 * The quiz client — thin `fetchJSON` wrappers over the quiz endpoints
 * (`backend/routes/quiz.py`, mounted at `/api/quiz`).
 *
 * Three of them had no frontend caller at all before #537: `GET /attempts`,
 * `GET /attempts/{id}` and `POST /attempts/{id}/answer` (R1 §H). They are what
 * make resume, history and server-side grading possible, so the quiz leans on
 * all three.
 *
 * This is the only quiz client. `lib/api.ts` carries the shared `fetchJSON` and
 * the non-quiz routes; its own quiz wrappers went with `QuizPanel`.
 */

import { fetchJSON, type StudentConfidence } from "@/lib/api";
import type {
  AnswerResult,
  AttemptDetail,
  AttemptsPage,
  GenerateResult,
  QuizConfig,
  SubmitResult,
} from "./types";

/** `GET /api/quiz/config` — unauthenticated; the ONLY source of count/difficulty
 *  option lists. Never enumerate those values in client code. */
export const fetchQuizConfig = (): Promise<QuizConfig> =>
  fetchJSON<QuizConfig>("/api/quiz/config");

/**
 * `POST /api/quiz/generate`.
 *
 * `include_answer_key: false` is no longer load-bearing: #546 flipped the
 * server default to `false`, so omitting it would get the same keyless
 * response (no per-option `correct` booleans, no explanations — the shape
 * that makes client-side grading impossible and forces every verdict through
 * `answerQuestion`, where the server grades, per R-2).
 *
 * It stays on the wire anyway, for two reasons: it states the contract this
 * client is written against rather than inheriting whatever the default
 * happens to be, and the backend counts callers that OMIT the flag as
 * flag-unaware stragglers (`quiz.answer_key_flag_omitted`) while it decides
 * whether the parameter can be deleted. Dropping it here would put this
 * client in that count and muddy the signal. Delete this line when the
 * parameter goes (#546).
 *
 * `use_shared_context` and `model_pref` are left at their server defaults —
 * the redesign has no surface for either.
 *
 * `sourceAttemptId` is the client half of G5, "practise the ones you missed":
 * name the attempt and the server re-serves the items that were actually
 * missed, verbatim, generating only what it cannot recover. We deliberately
 * do NOT send question hashes — they are internal and stripped from every
 * response — so the server derives the misses from that attempt's own
 * recorded answers. The response's `source` block says what it did.
 */
export const generateQuiz = (p: {
  questionFormat?: string;
  userId: string;
  conceptNodeId: string;
  numQuestions: number;
  difficulty: string;
  /** W7.8: Practice (default) | Exam Twin. Omitted → server default practice. */
  sessionMode?: "practice" | "exam_twin";
  sourceAttemptId?: string | null;
  /** #760: lets the session cancel or time out a generation it gave up on. */
  signal?: AbortSignal;
  /** A set the student asked for by name: quiz that concept as asked, with
   *  no weak-prerequisite redirect. Sent only when true. */
  explicitConcept?: boolean;
}): Promise<GenerateResult> =>
  fetchJSON<GenerateResult>("/api/quiz/generate", {
    method: "POST",
    ...(p.signal ? { signal: p.signal } : {}),
    body: JSON.stringify({
      user_id: p.userId,
      concept_node_id: p.conceptNodeId,
      num_questions: p.numQuestions,
      difficulty: p.difficulty,
      include_answer_key: false,
      ...(p.questionFormat ? { question_format: p.questionFormat } : {}),
      // Omitted rather than sent as null: every other generate is an ordinary
      // one, and the route's response only carries `source` when asked.
      ...(p.sourceAttemptId ? { source_attempt_id: p.sourceAttemptId } : {}),
      // W7.8: only send when non-default so Practice digests stay lean.
      ...(p.sessionMode && p.sessionMode !== "practice"
        ? { session_mode: p.sessionMode }
        : {}),
      ...(p.explicitConcept ? { explicit_concept: true } : {}),
    }),
  });

/**
 * `POST /api/quiz/attempts/{id}/answer` — the server-side grader. Idempotent on
 * `(attempt_id, question_index)`: replaying an answer returns the FIRST recorded
 * response with `recorded: false` rather than revising it.
 *
 * `confidence` (learning-loop spec §13 A132) is the student's optional stated
 * confidence, A127's label. It is sent only when one was chosen: a skip sends
 * no key at all, which the route records as absent — never as a default
 * level. The route maps the label onto the §3.3 scale and keeps it with the
 * answer's mastery evidence.
 *
 * `time_ms` is accepted by the route and stored, but nothing ever reads it
 * back and the redesign does not surface it, so it is deliberately omitted
 * rather than sent as junk.
 * TODO(#537-followup: per-question timing) — send it once something displays
 * it (gap G10).
 */
export const answerQuestion = (
  attemptId: string,
  p: {
    questionIndex: number;
    selectedIndex: number | null;
    questionId: number;
    answerText?: string;
    confidence?: StudentConfidence | null;
  },
): Promise<AnswerResult> =>
  fetchJSON<AnswerResult>(`/api/quiz/attempts/${encodeURIComponent(attemptId)}/answer`, {
    method: "POST",
    body: JSON.stringify({
      question_index: p.questionIndex,
      ...(p.answerText !== undefined ? { answer_text: p.answerText } : { selected_index: p.selectedIndex }),
      question_id: p.questionId,
      ...(p.confidence ? { confidence: p.confidence } : {}),
    }),
  });

/**
 * `POST /api/quiz/submit` — the only call that scores the attempt, moves
 * mastery and pays XP. Per-question `/answer` calls do NOT complete an attempt
 * (gap G7), so this is always called at the end.
 *
 * `answers` is belt-and-braces: the route reconciles against `quiz_responses`
 * and a recorded row always wins, so `[]` scores correctly when every question
 * went through `/answer`. We still send the local answers — they cover the
 * questions whose `/answer` call was lost.
 */
export const submitQuiz = (
  attemptId: string,
  answers: { question_id: number; selected_label: string }[],
  signal?: AbortSignal,
): Promise<SubmitResult> =>
  fetchJSON<SubmitResult>("/api/quiz/submit", {
    method: "POST",
    ...(signal ? { signal } : {}),
    // #866 K17: the results' "Review what's due (N)" reads Study's review
    // session, one per the student's LOCAL day (JS getTimezoneOffset)
    body: JSON.stringify({ quiz_id: attemptId, answers, tz_offset_min: new Date().getTimezoneOffset() }),
  });

/** `GET /api/quiz/attempts` — paginated, user-scoped, newest first. There is no
 *  concept/status filter param (gap G2/G3); filter the page client-side. */
export const listAttempts = (
  userId: string,
  p: { limit?: number; offset?: number } = {},
): Promise<AttemptsPage> => {
  const params = new URLSearchParams({ user_id: userId });
  if (p.limit !== undefined) params.set("limit", String(p.limit));
  if (p.offset !== undefined) params.set("offset", String(p.offset));
  return fetchJSON<AttemptsPage>(`/api/quiz/attempts?${params.toString()}`);
};

/** `GET /api/quiz/attempts/{id}` — resume. A completed or abandoned attempt
 *  answers 200 with `resumable: false` and `questions: []`, so this is not a
 *  results-review endpoint (gap G5). */
export const getAttempt = (attemptId: string): Promise<AttemptDetail> =>
  fetchJSON<AttemptDetail>(`/api/quiz/attempts/${encodeURIComponent(attemptId)}`);
