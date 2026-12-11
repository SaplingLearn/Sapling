// A plan's practice exam (its last session, `practice_sample`): `/probe/next`
// hands it over as `exam` in place of a check-in item, the chat runs it as a
// quiz (components/learn/tutor/inChat/ChatExam), and this ends it, so the
// session moves on to its plan (backend services/loop/probe.py::probe_exam_done).
import { fetchJSON, type LoopLearningScope, type LoopPhase, type LoopProbeNext } from "./api";

/** The exam: its concepts (the plan's sample, in order) and how many questions in all. */
export type LoopProbeExam = Extract<LoopProbeNext, { exam: unknown }>["exam"];

/** One of a taken exam's quizzes, as the server keeps it (the probe
 *  document's `exam_results`): its concept (null once deleted) and its score. */
export interface LoopExamResult { concept_id: string | null; score: number; total: number }

/** /probe/exam-done's answer: the session's next phase (its plan) and the
 *  exam's results, as kept. */
export type LoopExamDone = LoopLearningScope & { done: true; phase: LoopPhase; practice_exam_results: LoopExamResult[] };

/** The exam's quizzes were taken (`attemptIds`, the Quiz section's own
 *  attempts, in the order taken): the server keeps their scores, which stay
 *  in the transcript, and the session moves on to its plan. */
export const finishLoopExam = (sessionId: string, userId: string, attemptIds: string[]) =>
  fetchJSON<LoopExamDone>("/api/learn/loop/probe/exam-done", {
    method: "POST", body: JSON.stringify({ session_id: sessionId, user_id: userId, attempt_ids: attemptIds }),
  });
