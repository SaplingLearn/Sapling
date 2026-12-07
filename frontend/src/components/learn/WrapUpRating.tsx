"use client";
import React, { useEffect, useState } from "react";
import { submitFeedback } from "@/lib/api";
import { useUser } from "@/context/UserContext";
import { mayPrompt, recordPrompt, releaseFeedbackSlot, tryClaimFeedbackSlot } from "@/lib/feedbackPacing";
import { cn } from "@/lib/cn";
import { BUBBLE } from "../chat/ChatPanel";
import { SessionRatingScale } from "./SessionRatingScale";

const THANKS_COPY = "Thanks. That helps the tutor get better.";
const FAILED_COPY = "Couldn't send your feedback. Try again.";

/**
 * Whether the wrap-up of `sessionId` asks "How was that session?". It is asked
 * on the wrap-up itself, never later over another page (the shell's
 * SessionFeedbackGlobal used to open it once the student left /learn, over
 * Study). lib/feedbackPacing.ts still decides: once per session, the session
 * prompt's cooldown and the gap between any two prompts. Called once, when the
 * wrap-up arrives — an event, so before the commit whose effect lifts the
 * session's feedback hold: the shell's pulse, waiting for that release, then
 * finds this ask recorded and the slot taken, and does not open on top of it.
 * The slot is given back when the wrap-up goes (LoopLearn releases it with the
 * ask, so a wrap-up left before this card mounted never keeps it).
 */
export function claimWrapUpAsk(sessionId: string): boolean {
  if (!mayPrompt("session", sessionId) || !tryClaimFeedbackSlot("session")) return false;
  recordPrompt("session", sessionId); // asked when shown: a skip counts too
  return true;
}

export type WrapUpAsk = { sessionId: string; topic?: string };

/**
 * The wrap-up's ask (PR #866 review U9): visible only while a close is on
 * screen, and the feedback slot `claimWrapUpAsk` took is given back whenever
 * the visible ask goes — the close cleared, replaced, or the screen unmounted —
 * not only when WrapUpRating unmounts, which a wrap-up left before the card
 * mounted never did.
 */
export function useWrapUpAsk(closeShown: unknown): readonly [WrapUpAsk | null, (ask: WrapUpAsk | null) => void] {
  const [ask, setAsk] = useState<WrapUpAsk | null>(null);
  const visible = closeShown ? ask : null;
  useEffect(() => (visible ? () => releaseFeedbackSlot("session") : undefined), [visible]);
  return [visible, setAsk] as const;
}

type Sent = "idle" | "sending" | "sent" | "failed";

/**
 * The wrap-up's rating (design: Chat.dc.html "Wrap-up"; shown only when
 * `claimWrapUpAsk` said so): the tutor asks "How was that session?" at the
 * end of its wrap-up turn, over main's four boxes. One click sends it as the
 * session's feedback row (the shape SessionFeedbackFlow sends), then the row
 * thanks the student.
 */
export function WrapUpRating({ sessionId, topic }: { sessionId: string; topic?: string }) {
  const { userId } = useUser();
  const [rating, setRating] = useState<number | null>(null);
  const [sent, setSent] = useState<Sent>("idle");
  useEffect(() => () => releaseFeedbackSlot("session"), []);
  const locked = sent === "sending" || sent === "sent";
  const send = async (value: number) => {
    if (!userId || locked) return;
    setRating(value);
    setSent("sending");
    try {
      await submitFeedback({ user_id: userId, type: "session", rating: value, selected_options: [], session_id: sessionId, topic });
      setSent("sent");
    } catch {
      setSent("failed");
    }
  };
  return (
    <section data-testid="loop-close-rating" aria-labelledby="loop-close-rating-h" className="fade-in flex flex-col gap-2">
      <p id="loop-close-rating-h" className={cn(BUBBLE, "m-0")}>How was that session?</p>
      <SessionRatingScale value={rating} onSelect={(v) => void send(v)} disabled={locked} testIdPrefix="loop-close-rating" />
      {/* Always in the DOM, so the outcome is announced (spec §13 A135). */}
      <div aria-live="polite" className="text-sm text-text-muted">
        {sent === "sent" && <span role="status" data-testid="loop-close-rating-sent">{THANKS_COPY}</span>}
        {sent === "failed" && <span role="status">{FAILED_COPY}</span>}
      </div>
    </section>
  );
}
