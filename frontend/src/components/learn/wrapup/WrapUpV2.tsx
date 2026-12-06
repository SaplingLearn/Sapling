"use client";
// The wrap-up, as a turn in the conversation (design: Chat.dc.html "Wrap-up";
// wf-wrap note 1). The tutor leads with what changed in one line and points to
// the full summary, the artifact card under it (it opens only when clicked,
// owner 2026-12-01), then the one thing to try next time. The rating stays small
// at the bottom, and after it the way on: New session · Back to the course.
import React, { useState } from "react";
import type { LoopCloseConcept, LoopCloseResponse } from "@/lib/api";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { LEVEL_WORDS, levelFor, type SkillLevel } from "@/lib/levels";
import { ChatIndent } from "../../chat/ChatPanel";
import { TutorTurn } from "../TutorTurn";
import { WrapUpRating } from "../WrapUpRating";

export const WRAPUP_COPY = {
  nothingMeasured: "Nothing measured yet",
  steady: "Everything held steady or went up a little",
  niceWork: "Nice work.",
  summaryBelow: "The full summary is below.",
  nextTime: "One thing to try next time:",
} as const;

const RANK: Record<SkillLevel, number> = { not_started: 0, novice: 1, develop: 2, profic: 3 };

/** The lead, in the design's words: the biggest level-up ("Recursion moved
 *  up to Developing"), else "Everything held steady or went up a little";
 *  nothing measured says so. */
export function wrapHeadline(concepts: readonly LoopCloseConcept[], names: Map<string, string>): { text: string; leadId: string | null } {
  if (concepts.length === 0) return { text: WRAPUP_COPY.nothingMeasured, leadId: null };
  const gain = (c: LoopCloseConcept) => RANK[levelFor(c.p_after)] - RANK[levelFor(c.p_before)];
  // a concept the graph has no name for is never the lead under a stand-in
  const up = concepts.filter((c) => gain(c) > 0 && names.get(c.node_id)).sort((a, b) => gain(b) - gain(a) || (b.p_after - b.p_before) - (a.p_after - a.p_before))[0];
  if (!up) return { text: WRAPUP_COPY.steady, leadId: null };
  return { text: `${names.get(up.node_id)} moved up to ${LEVEL_WORDS[levelFor(up.p_after)]}`, leadId: up.node_id };
}

/** "Nice work. Recursion moved up to Developing. The full summary is below."
 *  — praise only when something moved up. */
export function wrapLead(concepts: readonly LoopCloseConcept[], names: Map<string, string>): string {
  const h = wrapHeadline(concepts, names);
  return `${h.leadId ? `${WRAPUP_COPY.niceWork} ` : ""}${h.text}. ${WRAPUP_COPY.summaryBelow}`;
}

export function WrapUpV2({ close, names, onNew, rating, headingRef, summary, back }: {
  close: LoopCloseResponse;
  names: Map<string, string>;
  onNew?: () => void;
  rating: { sessionId: string; topic?: string } | null;
  /** The lead takes focus when the wrap-up replaces the lesson (A135). */
  headingRef: (el: HTMLElement | null) => void;
  /** The session summary's artifact card (the pane opens it). */
  summary?: React.ReactNode;
  /** "Back to CS 112": the course the session was in. */
  back?: { label: string; onClick: () => void } | null;
}) {
  const rec = close.close;
  // The way on shows once the rating is answered (or when none is asked).
  const [rated, setRated] = useState(false);
  return (
    <div className="flex flex-col gap-4" data-testid="loop-wrapup-v2">
        <div ref={headingRef} tabIndex={-1} className="outline-none" data-testid="loop-close-headline">
          <TutorTurn testId="loop-close-summary">
            {wrapLead(rec.concepts, names)}
            {rec.if_then && (
              <span data-testid="loop-close-if-then" className="mt-2 block">
                {WRAPUP_COPY.nextTime} <strong className="font-semibold">{rec.if_then}</strong>
              </span>
            )}
          </TutorTurn>
        </div>
        {summary && <ChatIndent>{summary}</ChatIndent>}
        {rating && <ChatIndent><WrapUpRating key={rating.sessionId} sessionId={rating.sessionId} topic={rating.topic} onRated={() => setRated(true)} /></ChatIndent>}
        {(!rating || rated) && <ChatIndent>
          <div data-testid="loop-close-done" className="flex flex-wrap items-center gap-1.5">
            {onNew && (
              <button type="button" data-testid="loop-close-new-session" className="btn btn--sm btn--primary" onClick={onNew}>
                {LEARNING_COPY.newSession}
              </button>
            )}
            {back && (
              <button type="button" data-testid="loop-close-back" className="btn btn--sm" onClick={back.onClick}>{back.label}</button>
            )}
          </div>
        </ChatIndent>}
    </div>
  );
}
