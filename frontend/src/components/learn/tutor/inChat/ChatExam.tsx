"use client";
// A plan's practice exam (its last session), taken in the chat in place of
// the check-in: the Quiz section's own questions on the plan's sample, no
// hints, every verdict held to the end (ChatQuiz, mode exam), then the score
// and the way on to the session's plan, which ends the exam on the server
// (lib/loopExam.ts) so the plan reads what it moved. The server keeps the
// exam's scores: its results stay in the transcript (ExamResults), under the
// session's greeting, once the session has moved on and after a reload.
import React, { useState } from "react";
import { finishLoopExam, type LoopExamDone, type LoopExamResult, type LoopProbeExam } from "@/lib/loopExam";
import { buildQuizHref } from "@/lib/quiz/source";
import { ChatQuiz, QuizSummary } from "./ChatQuiz";
import { useClaimComposer } from "./composerClaim";
import { examPlan, summaryLines, type ChatQuizRun } from "./chatQuizModel";
import { QuestionActions } from "../../question/QuestionCard";

export const CHAT_EXAM_COPY = {
  next: "See your plan", nextBusy: "Opening your plan…", failed: "Couldn't open your plan just now. Try again.",
  /** The composer while the exam runs: its questions are answered on their turns. */
  composer: "Answer the practice exam above. The chat opens again after it.",
} as const;

const NOTHING = () => {};

export function ChatExam({ exam, userId, sessionId, names, courseId, back, onDone }: {
  exam: LoopProbeExam; userId: string; sessionId: string; names: ReadonlyMap<string, string>; courseId: string | null; back: string;
  /** The exam is over on the server: its results and the session's next phase (its plan). */
  onDone: (r: LoopExamDone) => void;
}) {
  const { concepts, perConcept } = examPlan(exam.concept_ids, exam.questions);
  const [runs, setRuns] = useState<ChatQuizRun[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // no chatting mid-exam (a written question still takes the composer for its answer)
  useClaimComposer({ placeholder: CHAT_EXAM_COPY.composer, off: true, label: "", send: NOTHING, held: true });
  const next = (taken: ChatQuizRun[]) => {
    setBusy(true);
    setFailed(false);
    const attemptIds = taken.flatMap((r) => (r.attemptId ? [r.attemptId] : []));
    finishLoopExam(sessionId, userId, attemptIds).then(onDone, () => { setFailed(true); setBusy(false); });
  };
  return (
    <div data-testid="chat-exam" className="flex w-full flex-col gap-2">
      <ChatQuiz userId={userId} mode="exam" concepts={concepts} names={names} courseId={courseId} perConcept={perConcept} back={back}
        onFinished={setRuns}
        after={runs && <QuestionActions submit={{ label: CHAT_EXAM_COPY.next, busyLabel: CHAT_EXAM_COPY.nextBusy, busy, disabled: busy, onClick: () => next(runs), testId: "chat-exam-next" }} />} />
      {failed && <p role="alert" className="m-0 font-sans text-sm text-text-muted">{CHAT_EXAM_COPY.failed}</p>}
    </div>
  );
}

/** A taken exam's results, as the server keeps them: the score, each
 *  concept's, and the way to the quiz in Quiz. */
export function ExamResults({ results, names, back }: { results: readonly LoopExamResult[]; names: ReadonlyMap<string, string>; back: string }) {
  const runs = results.map((r) => ({ name: names.get(r.concept_id ?? "") ?? "", result: r }));
  const first = results.find((r) => r.concept_id)?.concept_id;
  return (
    <div data-testid="chat-exam-results" className="flex w-full flex-col">
      <QuizSummary lines={summaryLines("exam", runs)}
        reviewHref={first ? buildQuizHref({ concept: first }, { kind: "link", returnTo: back }) : null} />
    </div>
  );
}
