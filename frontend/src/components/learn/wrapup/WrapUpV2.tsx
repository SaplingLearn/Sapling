"use client";
// The wrap-up, as ONE tutor turn after the lesson (design: Chat.dc.html
// "Wrap-up"; wf-wrap note 1), spaced inside as any turn is: the lead says what
// changed in a sentence, and that the full summary is below when its card is
// there (the summary artifact, opened only when clicked, owner 2026-12-01);
// then the one thing to try next time, the goal's prerequisites by name, and
// "How was that session?". The way on is not here: the read-only bar that
// replaces the composer carries it (ReadOnlyBar), as in a reopened session.
import React from "react";
import type { LoopCloseConcept, LoopCloseResponse } from "@/lib/api";
import { LEVEL_WORDS, levelFor, type SkillLevel } from "@/lib/levels";
import { BUBBLE, TUTOR_ROW, TutorMark } from "../../chat/ChatPanel";
import { WrapUpRating } from "../WrapUpRating";

export const WRAPUP_COPY = {
  nothingMeasured: "You didn't answer any questions this session, so your progress stays where it was.",
  steady: "Everything held steady or went up a little.",
  niceWork: "Nice work.",
  summaryBelow: "The full summary is below.",
  nextTime: "One thing to try next time:",
} as const;

const RANK: Record<SkillLevel, number> = { not_started: 0, novice: 1, develop: 2, profic: 3 };

/** The lead, in the design's words: the biggest level-up ("Recursion moved
 *  up to Developing."), else "Everything held steady or went up a little.";
 *  with nothing answered, it says so and why nothing moved. */
export function wrapHeadline(concepts: readonly LoopCloseConcept[], names: Map<string, string>): { text: string; leadId: string | null } {
  if (concepts.length === 0) return { text: WRAPUP_COPY.nothingMeasured, leadId: null };
  const gain = (c: LoopCloseConcept) => RANK[levelFor(c.p_after)] - RANK[levelFor(c.p_before)];
  // a concept the graph has no name for is never the lead under a stand-in
  const up = concepts.filter((c) => gain(c) > 0 && names.get(c.node_id)).sort((a, b) => gain(b) - gain(a) || (b.p_after - b.p_before) - (a.p_after - a.p_before))[0];
  if (!up) return { text: WRAPUP_COPY.steady, leadId: null };
  return { text: `${names.get(up.node_id)} moved up to ${LEVEL_WORDS[levelFor(up.p_after)]}.`, leadId: up.node_id };
}

/** "Nice work. Recursion moved up to Developing. The full summary is below."
 *  — praise only when something moved up, and "below" only when the summary's
 *  card is (`hasSummary`). */
export function wrapLead(concepts: readonly LoopCloseConcept[], names: Map<string, string>, hasSummary: boolean): string {
  const h = wrapHeadline(concepts, names);
  return [h.leadId && WRAPUP_COPY.niceWork, h.text, hasSummary && WRAPUP_COPY.summaryBelow].filter(Boolean).join(" ");
}

export function WrapUpV2({ close, names, rating, headingRef, summary, goalLine }: {
  close: LoopCloseResponse;
  names: Map<string, string>;
  rating: { sessionId: string; topic?: string } | null;
  /** The lead takes focus when the wrap-up replaces the lesson (A135). */
  headingRef: (el: HTMLElement | null) => void;
  /** The session summary's artifact card, when the session has one (the pane opens it). */
  summary: React.ReactNode;
  /** "Your goal needs practice on … first." (sessionNotes' `goalPrereqLine`), else null. */
  goalLine: string | null;
}) {
  const rec = close.close;
  const ifThen = rec.if_then.trim();
  return (
    <div className={TUTOR_ROW} data-testid="loop-wrapup-v2">
      <TutorMark />
      <div ref={headingRef} tabIndex={-1} className={`${BUBBLE} outline-none`} data-testid="loop-close-headline">
        <p className="m-0" data-testid="loop-close-summary">{wrapLead(rec.concepts, names, !!summary)}</p>
      </div>
      {summary}
      {ifThen && (
        <p className={`${BUBBLE} m-0`} data-testid="loop-close-if-then">
          {WRAPUP_COPY.nextTime} <strong className="font-semibold">{ifThen}</strong>
        </p>
      )}
      {goalLine && <p className={`${BUBBLE} m-0`} data-testid="loop-close-goal">{goalLine}</p>}
      {rating && <WrapUpRating key={rating.sessionId} sessionId={rating.sessionId} topic={rating.topic} />}
    </div>
  );
}
