"use client";
// A plan's practice exam (its last session), taken in the chat in place of
// the check-in: the Quiz section's own questions on the plan's sample, no
// hints, every verdict held to the end (ChatQuiz, mode exam), then the score
// and the way on to the session's plan, which ends the exam on the server
// (lib/loopExam.ts) so the plan reads what it moved.
import React, { useState } from "react";
import { finishLoopExam, type LoopProbeExam } from "@/lib/loopExam";
import type { LoopLearningScope, LoopPhase } from "@/lib/api";
import { ChatQuiz } from "./ChatQuiz";
import { useClaimComposer } from "./composerClaim";
import { examPlan } from "./chatQuizModel";
import { QuestionActions } from "../../question/QuestionCard";

export const CHAT_EXAM_COPY = {
  next: "See your plan", nextBusy: "Opening your plan…", failed: "Couldn't open your plan just now. Try again.",
  /** The composer while the exam runs: its questions are answered on their turns. */
  composer: "Answer the practice exam above. The chat opens again after it.",
} as const;

const NOTHING = () => {};

export function ChatExam({ exam, userId, sessionId, names, courseId, back, onDone }: {
  exam: LoopProbeExam; userId: string; sessionId: string; names: ReadonlyMap<string, string>; courseId: string | null; back: string;
  /** The exam is over on the server: the session's next phase (its plan). */
  onDone: (r: LoopLearningScope & { phase: LoopPhase }) => void;
}) {
  const { concepts, perConcept } = examPlan(exam.concept_ids, exam.questions);
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // no chatting mid-exam (a written question still takes the composer for its answer)
  useClaimComposer({ placeholder: CHAT_EXAM_COPY.composer, off: true, label: "", send: NOTHING, held: true });
  const next = () => {
    setBusy(true);
    setFailed(false);
    finishLoopExam(sessionId, userId).then(onDone, () => { setFailed(true); setBusy(false); });
  };
  return (
    <div data-testid="chat-exam" className="flex w-full flex-col gap-2">
      <ChatQuiz userId={userId} mode="exam" concepts={concepts} names={names} courseId={courseId} perConcept={perConcept} back={back}
        onFinished={() => setFinished(true)}
        after={finished && <QuestionActions submit={{ label: CHAT_EXAM_COPY.next, busyLabel: CHAT_EXAM_COPY.nextBusy, busy, disabled: busy, onClick: next, testId: "chat-exam-next" }} />} />
      {failed && <p role="alert" className="m-0 font-sans text-sm text-text-muted">{CHAT_EXAM_COPY.failed}</p>}
    </div>
  );
}
