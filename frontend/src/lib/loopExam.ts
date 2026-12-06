// A plan's practice exam (its last session, `practice_sample`): `/probe/next`
// hands it over as `exam` in place of a check-in item, the chat runs it as a
// quiz (components/learn/tutor/inChat/ChatExam), and this ends it, so the
// session moves on to its plan (backend services/loop/probe.py::probe_exam_done).
import { fetchJSON, type LoopLearningScope, type LoopPhase, type LoopProbeNext } from "./api";

/** The exam: its concepts (the plan's sample, in order) and how many questions in all. */
export type LoopProbeExam = Extract<LoopProbeNext, { exam: unknown }>["exam"];

export const finishLoopExam = (sessionId: string, userId: string) =>
  fetchJSON<LoopLearningScope & { done: true; phase: LoopPhase }>("/api/learn/loop/probe/exam-done", {
    method: "POST", body: JSON.stringify({ session_id: sessionId, user_id: userId }),
  });
