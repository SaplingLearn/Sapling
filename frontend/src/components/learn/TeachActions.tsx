"use client";
// The action row under the last tutor turn (design: Chat.dc.html's footer
// actions, `.x-actions x-ind`): small buttons, the step forward first.
// After a verdict: Continue · Check me. While teaching: Check me · Explain it
// another way. LoopLearn decides every flag; this only draws.
import React from "react";
import { ChatIndent } from "../chat/ChatPanel";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { FEEDBACK_PENDING_COPY, isNoCheckNote } from "./checkNote";

export function TeachActions({
  feedback, feedbackPending, continueDisabled, checkMeDisabled, ungraded = false, pendingNote, streaming,
  checkNote, continueRef, checkMeRef, onContinue, onCheckMe, onExplainAgain,
}: {
  /** The feedback phase: Continue shows, and Check me is no longer primary. */
  feedback: boolean;
  /** The feedback turn failed: Continue retries it, Check me waits. */
  feedbackPending: boolean;
  continueDisabled: boolean;
  checkMeDisabled: boolean;
  /** "Just ask": an ungraded chat, so no Check me. */
  ungraded?: boolean;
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
}) {
  const note = "text-sm text-text-muted";
  // Nothing can be checked right now: said as a notice over the row, and
  // Check me is no longer the lead action (it can still be tried again).
  const noCheck = isNoCheckNote(checkNote);
  return (
    <ChatIndent>
      {/* Always in the DOM: a live region inserted with its text already in
          it is not reliably announced (spec §13 A135). */}
      <div aria-live="polite">
        {noCheck && (
          <div role="status" data-testid="loop-no-check-note"
            className="mb-2.5 flex max-w-160 items-start gap-2.5 rounded-md border border-border-strong bg-bg-subtle px-3.5 py-3 text-md leading-normal text-text">
            <span className="mt-0.5 flex-none text-text-muted"><Icon name="art-alert" size={15} /></span>
            <span>{checkNote}</span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {feedback && (
          <Button
            ref={continueRef}
            data-testid="loop-continue"
            size="sm"
            variant="primary"
            onClick={onContinue}
            disabled={continueDisabled}
          >
            {feedbackPending ? "Retry feedback" : "Continue"}
          </Button>
        )}
        {!ungraded && <Button
          ref={checkMeRef}
          data-testid="loop-check-me"
          size="sm"
          variant={feedback || noCheck ? "secondary" : "primary"}
          onClick={onCheckMe}
          disabled={checkMeDisabled}
          title={feedbackPending ? FEEDBACK_PENDING_COPY : "Get a question on this concept"}
        >
          Check me
        </Button>}
        {!feedback && !ungraded && onExplainAgain && (
          <Button data-testid="loop-explain-again" size="sm" onClick={onExplainAgain} disabled={streaming}>
            Explain it another way
          </Button>
        )}
        {pendingNote && <span role="status" className={note}>{FEEDBACK_PENDING_COPY}</span>}
        <span aria-live="polite">
          {checkNote && !noCheck && (
<span role="status" className={note}>{checkNote}</span>
          )}
        </span>
      </div>
    </ChatIndent>
  );
}
