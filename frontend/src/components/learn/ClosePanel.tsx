"use client";
import React, { useLayoutEffect, useRef } from "react";
import type { LoopCloseResponse } from "@/lib/api";
import { ChatIndent } from "../chat/ChatPanel";
import { focusInLog } from "../chat/followBottom";
import { modalOpen } from "./modalOpen";
import { QuestionNote } from "./question/QuestionCard";
import { TutorTurn } from "./TutorTurn";
import { WrapUpV2 } from "./wrapup/WrapUpV2";

/**
 * The wrap-up (design: Chat.dc.html "Wrap-up"): one tutor turn, its rating
 * last. "How was that session?" is asked here (`rating`), never after the
 * student has left. The way on (New session, a plan's next session) is the
 * read-only bar that stands where the composer was (ReadOnlyBar).
 */
export function ClosePanel({
  close, note, names, rating, summary, goalLine,
}: {
  close: LoopCloseResponse | null;
  /** Set when the stored close could not be read (the session was closed elsewhere). */
  note: string | null;
  names: Map<string, string>;
  /** The session the wrap-up asks to rate (`claimWrapUpAsk`), else null. */
  rating: { sessionId: string; topic?: string } | null;
  /** The session summary's artifact card, when the session has one. */
  summary: React.ReactNode;
  /** The goal's prerequisites by name, carried over from the lesson, else null. */
  goalLine: string | null;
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
    if (ready && !modalOpen()) focusInLog(focusTarget.current);
  }, [ready]);
  if (close) {
    return <WrapUpV2 close={close} names={names} rating={rating} headingRef={setFocusTarget} summary={summary} goalLine={goalLine} />;
  }
  return note ? (
    <div ref={setFocusTarget} tabIndex={-1} className="outline-none" data-testid="loop-close-note"><TutorTurn>{note}</TutorTurn></div>
  ) : <ChatIndent><QuestionNote live>Writing your summary…</QuestionNote></ChatIndent>;
}
