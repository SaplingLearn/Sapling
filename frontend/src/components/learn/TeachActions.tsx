"use client";
// The actions between checks, under the latest tutor turn (owner, 2026-12-05:
// not in the composer's top band). After a verdict: Continue (the step
// forward, a small primary button), then Check me. While teaching: Check me
// and Explain it another way, quiet text actions with an icon (the Tutor's
// small action, SectionAction's look: the words darken on hover, no pill). A
// chat's Check me names its concept ("Check me on linked lists"), and a chat
// about no course concept has none. LoopLearn decides every flag; this only draws.
import React from "react";
import { ChatIndent } from "../chat/ChatPanel";
import { Icon } from "@/components/Icon";
import { FEEDBACK_PENDING_COPY, isNoCheckNote } from "./checkNote";
import { SECTION_ACTION } from "./tutor/SectionAction";

import { Button } from "@/components/ui";

/** A concept's name inside a sentence ("Check me on linked lists"): a
 *  sentence-case name is lowered; one that keeps its capitals ("Big-O
 *  notation", "Control Flow", "SQL joins") keeps its case. The course page's
 *  `inSentence` (chat/course/coursePlanCopy.ts) reads names the same way. */
export function conceptInSentence(name: string): string {
  const [first = "", ...rest] = name.split(/\s+/);
  const sentenceCase = /^[A-Z][a-z]*$/.test(first) && rest.every((w) => !/^[A-Z]/.test(w));
  return sentenceCase ? name.charAt(0).toLowerCase() + name.slice(1) : name;
}

/** A turn's quiet action: an icon and its words (the session notes' actions wear it too). */
export const TURN_ACTION = SECTION_ACTION;
/** The row of a turn's actions. */
export const TURN_ACTIONS_ROW = "flex flex-wrap items-center gap-x-4 gap-y-1.5";

export function TeachActions({
  feedback, feedbackPending, continueDisabled, checkMeDisabled, pendingNote, streaming,
  checkNote, continueRef, checkMeRef, onContinue, onCheckMe, onExplainAgain, concept,
}: {
  /** The feedback phase: Continue shows first. */
  feedback: boolean;
  /** The feedback turn failed: Continue retries it, Check me waits. */
  feedbackPending: boolean;
  continueDisabled: boolean;
  checkMeDisabled: boolean;
  /** Say why Check me waits (nothing else is said in the status line). */
  pendingNote: boolean;
  streaming: boolean;
  checkNote: string | null;
  continueRef: React.RefObject<HTMLButtonElement | null>;
  checkMeRef: React.RefObject<HTMLButtonElement | null>;
  onContinue: () => void;
  onCheckMe: () => void;
  /** While teaching: "Explain it another way" (sends that as a chat turn). */
  onExplainAgain?: () => void;
  /** A chat's concept: "Check me on <concept>"; null, a chat about none or
   *  about one with no check to pose (no Check me); absent, a session's plain
   *  "Check me". */
  concept?: string | null;
}) {
  const note = "text-sm text-text-muted";
  // Nothing can be checked right now: said in a line over the row.
  const noCheck = isNoCheckNote(checkNote);
  const showCheckMe = concept !== null;
  const checkMeLabel = concept ? `Check me on ${conceptInSentence(concept)}` : "Check me";
  const showExplain = !feedback && !!onExplainAgain;
  return (
    <ChatIndent>
      {/* Always in the DOM: a live region inserted with its text already in
          it is not reliably announced (spec §13 A135). */}
      <div aria-live="polite">
        {noCheck && (
          <p role="status" data-testid="loop-no-check-note" className="m-0 mb-1.5 flex max-w-160 items-start gap-2 text-md leading-normal text-text-dim">
            <span className="mt-0.5 flex-none text-text-muted"><Icon name="art-alert" size={14} /></span>
            <span>{checkNote}</span>
          </p>
        )}
      </div>
      <div data-testid="loop-turn-actions" className={TURN_ACTIONS_ROW}>
        {feedback && (
          <Button ref={continueRef} data-testid="loop-continue" variant="primary" size="sm"
            onClick={onContinue} disabled={continueDisabled}>
            {feedbackPending ? "Retry feedback" : "Continue"}
          </Button>
        )}
        {showCheckMe && (
          <button ref={checkMeRef} type="button" data-testid="loop-check-me" className={TURN_ACTION} onClick={onCheckMe}
            disabled={checkMeDisabled} title={feedbackPending ? FEEDBACK_PENDING_COPY : "Get a question on this concept"}>
            <Icon name="art-check" size={16} />{checkMeLabel}
          </button>
        )}
        {showExplain && (
          <button type="button" data-testid="loop-explain-again" className={TURN_ACTION} onClick={onExplainAgain} disabled={streaming}>
            <Icon name="art-bulb" size={16} />Explain it another way
          </button>
        )}
        {pendingNote && <span role="status" className={note}>{FEEDBACK_PENDING_COPY}</span>}
        <span aria-live="polite">
          {checkNote && !noCheck && <span role="status" className={note}>{checkNote}</span>}
        </span>
      </div>
    </ChatIndent>
  );
}
