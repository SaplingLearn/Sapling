"use client";
// The end of the session's log: the check-in, the plan, the open prompt, the
// actions between checks, or the wrap-up. One per phase — the conversation is
// the same log throughout (Chat.dc.html), so only its tail changes.
import React from "react";
import { ChatIndent } from "../chat/ChatPanel";
import type { LoopCloseResponse, LoopDiagnosis, LoopPhase, LoopPlanConcept, LoopPlanStarting, LoopPrequestion, LoopPrequestionGuess, LoopProbeItem, LoopSelfExplain } from "@/lib/api";
import { tutorSessionHref } from "@/lib/returnTarget";
import type { ExamOnScreen } from "@/lib/learn/useLoopProbe";
import type { LoopExamDone } from "@/lib/loopExam";
import type { Draft } from "./loopShared";
import { SELF_EXPLAIN_SAVED_COPY } from "@/lib/learn/copy";
import { allOf } from "@/lib/learn/predicates";
import { ProbePanel } from "./ProbePanel";
import { PlanV2 } from "./plan/PlanV2";
import { ClosePanel } from "./ClosePanel";
import { PrequestionCard } from "./PrequestionCard";
import { SelfExplainCard } from "./SelfExplainCard";
import { TeachActions } from "./TeachActions";
import { ChatExam } from "./tutor/ChatParts";
import type { WrapUpAsk } from "./WrapUpRating";

export interface LoopTailProps {
  phase: LoopPhase;
  /** Node id → concept name, for the plan and the wrap-up. */
  names: Map<string, string>;
  /** Kept cards whose row is not in the log (a reload): at the top of the tail. */
  unanchored: React.ReactNode;
  /** The open check, when its pose is not in the log to anchor it. */
  checkCard: React.ReactNode;
  /** The chat's own artifacts and the plan line under them. */
  artsTail: React.ReactNode;
  /** A plan's last session: its practice exam stands in for the check-in. */
  exam: {
    /** The exam handed over for the session on screen (`examFor`), else null. */
    on: ExamOnScreen | null;
    userId: string;
    courseId: string | null;
    /** The exam is over on the server: its session, its results and that
     *  session's next phase (its plan). */
    onDone: (sid: string, r: LoopExamDone) => void;
  };
  probe: {
    item: LoopProbeItem | null;
    count: number;
    draft: Draft;
    setDraft: React.Dispatch<React.SetStateAction<Draft>>;
    note: string | null;
    busy: boolean;
    loadFailed: boolean;
    onSubmit: () => void;
    onIdk: () => void;
    onRetry: () => void;
  };
  plan: {
    diagnosis: LoopDiagnosis | null;
    concepts: LoopPlanConcept[] | null;
    starting: LoopPlanStarting[];
    busy: boolean;
    loadFailed: boolean;
    onApprove: () => void;
    onRetry: () => void;
    goal: { has: boolean; disabled: boolean; open: () => void };
    goalRef: React.RefObject<HTMLButtonElement | null>;
    artifact: React.ReactNode;
  };
  close: {
    close: LoopCloseResponse | null;
    note: string | null;
    rating: WrapUpAsk | null;
    /** The summary's artifact card, when the session has one. */
    summary: React.ReactNode;
    /** The goal's prerequisites by name (the wrap-up carries it over), else null. */
    goalLine: string | null;
  };
  teach: {
    /** A chat's quick checks' concept; undefined in a plan or a session. */
    concept?: string | null;
    feedback: boolean;
    feedbackPending: boolean;
    streaming: boolean;
    checkNote: string | null;
    continueDisabled: boolean;
    checkMeDisabled: boolean;
    continueRef: React.RefObject<HTMLButtonElement | null>;
    checkMeRef: React.RefObject<HTMLButtonElement | null>;
    onContinue: () => void;
    onCheckMe: () => void;
    /** Chat.dc.html's "Explain it another way": only after a teaching turn. */
    onExplainAgain?: () => void;
  };
  prompts: {
    /** Spec §13 A138: the segment's ungraded opening guess. */
    prequestion: LoopPrequestion | null;
    guessBusy: boolean;
    onGuess: (guess: LoopPrequestionGuess) => void;
    onExplain: () => void;
    /** Spec §13 A139: the feedback's "why" prompt. */
    selfExplain: LoopSelfExplain | null;
    explainBusy: boolean;
    explainSaved: boolean;
    explainRef: React.RefObject<HTMLTextAreaElement | null>;
    onExplainDraft: (held: boolean) => void;
    onExplainSend: (reply: string) => void;
    onExplainSkip: () => void;
  };
  /** An open check holds the tail: the check card is the one way to answer it. */
  itemOpen: boolean;
  /** A quiz or exam in the log is still being answered: the actions between
   *  checks wait until it is done. */
  runOpen: boolean;
  /** A written answer or a start is in flight: the prompts wait for it. */
  busy: boolean;
}

/** Between checks: Continue (after feedback), Check me, and the check's status line. */
function LoopTeachActions({ teach }: { teach: LoopTailProps["teach"] }) {
  return (
    <TeachActions concept={teach.concept}
      feedback={teach.feedback}
      feedbackPending={teach.feedbackPending}
      continueDisabled={teach.continueDisabled}
      checkMeDisabled={teach.checkMeDisabled}
      pendingNote={allOf(teach.feedbackPending, !teach.streaming, !teach.checkNote)}
      streaming={teach.streaming}
      checkNote={teach.checkNote}
      continueRef={teach.continueRef}
      checkMeRef={teach.checkMeRef}
      onContinue={teach.onContinue}
      onCheckMe={teach.onCheckMe}
      onExplainAgain={teach.onExplainAgain}
    />
  );
}

export function LoopTail(p: LoopTailProps): React.ReactNode {
  if (p.phase === "probe") {
    const ex = p.exam.on;
    if (ex) {
      return <>{p.unanchored}<ChatExam exam={ex} userId={p.exam.userId} sessionId={ex.sid} names={p.names}
        courseId={p.exam.courseId} back={tutorSessionHref(ex.sid)} onDone={(r) => p.exam.onDone(ex.sid, r)} /></>;
    }
    return (
      <>{p.unanchored}<ProbePanel
        item={p.probe.item}
        count={p.probe.count}
        draft={p.probe.draft}
        setDraft={p.probe.setDraft}
        note={p.probe.note}
        busy={p.probe.busy}
        loadFailed={p.probe.loadFailed}
        answerInComposer
        onSubmit={p.probe.onSubmit}
        onIdk={p.probe.onIdk}
        onRetry={p.probe.onRetry}
      /></>
    );
  }
  if (p.phase === "plan") {
    return (
      <PlanV2 diagnosis={p.plan.diagnosis} names={p.names} plan={p.plan.concepts} starting={p.plan.starting}
        busy={p.plan.busy} loadFailed={p.plan.loadFailed} onApprove={p.plan.onApprove}
        onRetry={p.plan.onRetry}
        goal={p.plan.goal} goalRef={p.plan.goalRef} artifact={p.plan.artifact} />
    );
  }
  if (p.phase === "close") {
    return <ClosePanel close={p.close.close} note={p.close.note} names={p.names}
      rating={p.close.rating} summary={p.close.summary} goalLine={p.close.goalLine} />;
  }
  const { prequestion, selfExplain } = p.prompts;
  return (
    <>
      {p.unanchored}
      {p.checkCard}
      {!p.itemOpen && (prequestion ? (
        // spec §13 A138: the segment opens on its ungraded guess (one open prompt)
        <ChatIndent>
          <PrequestionCard
            key={prequestion.question_hash}
            prequestion={prequestion}
            busy={p.prompts.guessBusy || p.busy}
            onGuess={p.prompts.onGuess}
            onExplain={p.prompts.onExplain}
          />
        </ChatIndent>
      ) : selfExplain ? (
        // spec §13 A139: the feedback's "why" prompt stands in for Continue / Check me
        <ChatIndent>
          <SelfExplainCard
            key={selfExplain.prompt_id}
            prompt={selfExplain}
            inputRef={p.prompts.explainRef}
            busy={p.prompts.explainBusy || p.busy} saving={p.prompts.explainBusy} onDraft={p.prompts.onExplainDraft}
            onSend={p.prompts.onExplainSend}
            onSkip={p.prompts.onExplainSkip}
          />
        </ChatIndent>
      ) : !p.teach.streaming && !p.runOpen && <LoopTeachActions teach={p.teach} />)}
      {p.artsTail}
      {/* Always in the DOM, so a close that must wait, or a saved explanation, is announced (spec §13 A135, A139). */}
      <div aria-live="polite">
        {p.close.note && <div role="status" className="text-sm text-text-muted">{p.close.note}</div>}
        {p.prompts.explainSaved && (
          <div role="status" data-testid="loop-self-explain-saved" className="text-sm text-text-muted">{SELF_EXPLAIN_SAVED_COPY}</div>
        )}
      </div>
    </>
  );
}
