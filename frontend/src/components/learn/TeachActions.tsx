"use client";
// The action row under the last tutor turn (design: Chat.dc.html's footer
// actions, `.x-actions x-ind`): small buttons, the step forward first.
// After a verdict: Continue · Check me. While teaching: Check me · Explain it
// another way. LoopLearn decides every flag; this only draws.
import React from "react";
import { ChatIndent } from "../chat/ChatPanel";
import { FEEDBACK_PENDING_COPY } from "./checkNote";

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
  return (
    <ChatIndent>
      <div className="flex flex-wrap items-center gap-1.5">
        {feedback && (
          <button
            ref={continueRef}
            data-testid="loop-continue"
            className="btn btn--sm btn--primary"
            onClick={onContinue}
            disabled={continueDisabled}
          >
            {feedbackPending ? "Retry feedback" : "Continue"}
          </button>
        )}
        {!ungraded && <button
          ref={checkMeRef}
          data-testid="loop-check-me"
          className={feedback ? "btn btn--sm" : "btn btn--sm btn--primary"}
          onClick={onCheckMe}
          disabled={checkMeDisabled}
          title={feedbackPending ? FEEDBACK_PENDING_COPY : "Get a question on this concept"}
        >
          Check me
        </button>}
        {!feedback && !ungraded && onExplainAgain && (
          <button data-testid="loop-explain-again" className="btn btn--sm" onClick={onExplainAgain} disabled={streaming}>
            Explain it another way
          </button>
        )}
        {pendingNote && <span role="status" className={note}>{FEEDBACK_PENDING_COPY}</span>}
        {/* Always in the DOM: a live region inserted with its text already in
            it is not reliably announced (spec §13 A135). */}
        <span aria-live="polite">
          {checkNote && (
<span role="status" className={note}>{checkNote}</span>
          )}
        </span>
      </div>
    </ChatIndent>
  );
}
