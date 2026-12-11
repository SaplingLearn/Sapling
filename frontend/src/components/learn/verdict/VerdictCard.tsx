"use client";
// A graded answer's verdict (owner, 2026-12-06: "like another normal chat
// message"): quiet lines under the tutor's feedback, inside that turn. The
// result in plain words ("Right", "Partly right", "Not quite"), the concept's
// level after it, and at most one muted line (half credit, no credit, or a
// confident miss). No chip, card or colour: the feedback text says the rest.
// The next step is the action row's Continue (TeachActions).
//
// The skill is the learner model's (one measure, lib/levels.ts): the concept's
// belief just before the answer (`useVerdictSkill.snapshot`, taken at submit)
// against the one the graded turn left.
import React, { useCallback, useState } from "react";
import type { LoopCredit, LoopCreditReason, LoopLearnerState } from "@/lib/api";
import { LEVEL_WORDS, levelFor } from "@/lib/levels";

export const VERDICT_V2_COPY = {
  correct: "Right",
  partCredit: "Partly right",
  notQuite: "Not quite",
  sure: "You were sure about this one, so take a moment with it.",
  noCredit: "No skill change this time: the worked steps came before your answer.",
  tryOnOwn: "Try the next one on your own.",
} as const;

const REASON_WHY: Record<LoopCreditReason, string> = {
  hint: "you used a hint",
  recheck: "this idea was already checked earlier this session",
  low_confidence: "the tutor couldn't be fully sure how to read it",
  multi_concept: "it tests more than one concept at once",
  same_sitting: "you'd already answered this concept in this sitting",
};

/** The result in a word or two: Right, Partly right (it counts in part), Not quite. */
export function verdictTitle(verdict: string, credit?: LoopCredit | null): string {
  if (verdict !== "correct") return VERDICT_V2_COPY.notQuite;
  return credit === "partial" ? VERDICT_V2_COPY.partCredit : VERDICT_V2_COPY.correct;
}

/** The one credit line, or null when the title says it all (full credit, a miss). */
export function creditLine(credit: LoopCredit | null | undefined, reasons: readonly LoopCreditReason[], concept: string): string | null {
  if (credit === "none") return `${VERDICT_V2_COPY.noCredit} ${VERDICT_V2_COPY.tryOnOwn}`;
  if (credit !== "partial") return null;
  if (reasons.length === 1 && reasons[0] === "hint") {
    return `You used a hint, so this counts half toward ${concept}. ${VERDICT_V2_COPY.tryOnOwn}`;
  }
  const why = reasons.filter((r) => REASON_WHY[r]).map((r) => REASON_WHY[r]);
  const joined = why.length < 2 ? why.join("") : `${why.slice(0, -1).join(", ")} and ${why[why.length - 1]}`;
  return joined ? `This counts partly toward ${concept}, because ${joined}.` : `This counts partly toward ${concept}.`;
}

/** A belief that is a measurement (not the model's prior). */
function measured(s: LoopLearnerState | null | undefined): s is LoopLearnerState {
  return !!s && s.measured !== false;
}

/** "Developing" (a new level, the first measurement, or no move),
 *  "Developing, a little higher" (a move within the level): the level alone
 *  (the verdict puts the concept before it). Null when the turn left no
 *  measurement. */
export function skillChangeLine(
  before: LoopLearnerState | null | undefined,
  after: LoopLearnerState | null | undefined,
): string | null {
  if (!measured(after)) return null;
  const to = levelFor(after.p_known);
  const line = LEVEL_WORDS[to];
  if (!measured(before) || levelFor(before.p_known) !== to) return line;
  const delta = after.p_known - before.p_known;
  if (Math.abs(delta) < 0.005) return line;
  return `${line}, a little ${delta > 0 ? "higher" : "lower"}`;
}

/** The learner state as it stood when the answer was submitted. */
export function useVerdictSkill() {
  const [before, setBefore] = useState<Record<string, LoopLearnerState>>({});
  const snapshot = useCallback((states: Record<string, LoopLearnerState>) => setBefore({ ...states }), []);
  return { before, snapshot };
}

export function Verdict({ verdict, credit, reasons = [], concept, before, after, held, children }: {
  verdict: string;
  credit?: LoopCredit | null;
  reasons?: LoopCreditReason[];
  /** The checked concept's name. */
  concept: string;
  before?: LoopLearnerState | null;
  after?: LoopLearnerState | null;
  /** A confident miss: the next step waits while the student reads (W2.5). */
  held: boolean;
  /** More quiet lines after it (a chat's "Counts toward …"). */
  children?: React.ReactNode;
}) {
  const yes = verdict === "correct";
  const credited = yes ? creditLine(credit, reasons, concept) : null;
  const skill = skillChangeLine(before, after);
  const line = credited ?? (!yes && held ? VERDICT_V2_COPY.sure : null);
  return (
    <div data-testid="loop-verdict" data-verdict={verdict} data-credit={yes ? credit ?? undefined : undefined}
      className="flex flex-col gap-1 font-sans text-sm leading-normal text-text-muted">
      <p className="m-0">
        <span data-testid="loop-verdict-title" className="font-semibold text-text-dim">{verdictTitle(verdict, credit)}</span>
        {skill && (
          <>
            <span aria-hidden> · </span><span className="sr-only">. </span>
            {concept}: <span data-testid="loop-verdict-skill">{skill}</span>
          </>
        )}
      </p>
      {line && <p className="m-0" data-testid={credited ? "loop-verdict-credit" : "loop-verdict-sure"}>{line}</p>}
      {children}
    </div>
  );
}

type VerdictState = { verdict: string; nodeId: string | null; credit?: LoopCredit | null; reasons?: LoopCreditReason[] };

/** The verdict LoopLearn shows under the feedback (its "Next up" is on Continue). */
export function VerdictSlot({ verdict, concept, before, after, held, children }: {
  verdict: VerdictState;
  concept: string | null;
  /** The learner state at submit, and now. */
  before: Record<string, LoopLearnerState>;
  after: Record<string, LoopLearnerState>;
  held: boolean;
  children?: React.ReactNode;
}) {
  const node = verdict.nodeId;
  return (
    <Verdict verdict={verdict.verdict} credit={verdict.credit} reasons={verdict.reasons} concept={concept || "this concept"}
      before={node ? before[node] : null} after={node ? after[node] : null} held={held}>{children}</Verdict>
  );
}
