"use client";
import React, { useLayoutEffect, useRef } from "react";
import type { LoopCloseResponse } from "@/lib/api";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { Button } from "@/components/ui";
import { ChatIndent } from "../chat/ChatPanel";
import { modalOpen } from "./modalOpen";
import { QuestionNote } from "./question/QuestionCard";
import { TutorTurn } from "./TutorTurn";
import { WrapUpV2 } from "./wrapup/WrapUpV2";

/**
 * The wrap-up (design: Chat.dc.html "Wrap-up"): the summary turn, the rating,
 * then New session · Back to the course. "How was that session?" is asked
 * here (`rating`), never after the student has left.
 */
export function ClosePanel({
  close, note, names, onNew, rating, summary, back,
}: {
  /** Back to the Tutor home to start the next session. */
  onNew?: () => void;
  close: LoopCloseResponse | null;
  /** Set when the stored close could not be read (the session was closed elsewhere). */
  note: string | null;
  names: Map<string, string>;
  /** The session the wrap-up asks to rate (`claimWrapUpAsk`), else null. */
  rating: { sessionId: string; topic?: string } | null;
  /** The session summary's artifact card. */
  summary?: React.ReactNode;
  /** "Back to CS 112". */
  back?: { label: string; onClick: () => void } | null;
}) {
  // spec §13 A135: the wrap-up replaces the lesson (and the Wrap up button
  // that asked for it), so once it is there its lead — or the note that the
  // session was closed elsewhere — takes focus and is read out.
  const focusTarget = useRef<HTMLElement | null>(null);
  const setFocusTarget = (el: HTMLElement | null) => {
    focusTarget.current = el;
  };
  const ready = close !== null || note !== null;
  useLayoutEffect(() => {
    if (ready && !modalOpen()) focusTarget.current?.focus();
  }, [ready]);
  if (!close) {
    return (
      <div className="flex flex-col gap-4" data-testid={note ? "loop-close-done" : undefined}>
          {note ? (
            <>
              <div ref={setFocusTarget} tabIndex={-1} className="outline-none"><TutorTurn>{note}</TutorTurn></div>
              {onNew && (
                <ChatIndent>
                  <Button data-testid="loop-close-new-session" size="sm" variant="primary" onClick={onNew}>
                    {LEARNING_COPY.newSession}
                  </Button>
                </ChatIndent>
              )}
            </>
          ) : <ChatIndent><QuestionNote live>Writing your summary…</QuestionNote></ChatIndent>}
      </div>
    );
  }
  return <WrapUpV2 close={close} names={names} onNew={onNew} rating={rating} headingRef={setFocusTarget} summary={summary} back={back} />;
}
