"use client";
// The graded check's verdict (design: Chat.dc.html "Answer marked correct",
// "Half credit", "Not quite"): a row under a rule at the foot of the question
// card — the title as a chip, then the concept's skill in one line — and at
// most one muted line after it (half credit, no credit, or a confident miss).
// The next step is the action row's Continue (TeachActions).
//
// The skill is the learner model's (one measure, lib/levels.ts): the concept's
// belief just before the answer (`useVerdictSkill.snapshot`, taken at submit)
// against the one the graded turn left.
import { Chip } from "@/components/ui";
import React, { useCallback, useState } from "react";
import { motion } from "framer-motion";
import type { LoopCredit, LoopCreditReason, LoopLearnerState } from "@/lib/api";
import { LEVEL_WORDS, levelFor } from "@/lib/levels";
import { useMotionPresets } from "@/lib/motion";

export const VERDICT_V2_COPY = {
  correct: "Correct",
  halfCredit: "Correct, half credit",
  partCredit: "Correct, part credit",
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
};

/** The title: what happened, in two or three words. */
export function verdictTitle(verdict: string, credit?: LoopCredit | null, reasons: readonly LoopCreditReason[] = []): string {
  if (verdict !== "correct") return VERDICT_V2_COPY.notQuite;
  if (credit !== "partial") return VERDICT_V2_COPY.correct;
  return reasons.length === 1 && reasons[0] === "hint" ? VERDICT_V2_COPY.halfCredit : VERDICT_V2_COPY.partCredit;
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

/** "Loops: Developing" (a new level, the first measurement, or no move),
 *  "Loops: Developing, a little higher" (a move within the level). Null
 *  when the turn left no measurement. */
export function skillChangeLine(
  concept: string,
  before: LoopLearnerState | null | undefined,
  after: LoopLearnerState | null | undefined,
): string | null {
  if (!measured(after)) return null;
  const to = levelFor(after.p_known);
  const line = `${concept}: ${LEVEL_WORDS[to]}`;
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

export function VerdictCard({ verdict, credit, reasons = [], concept, before, after, held }: {
  verdict: string;
  credit?: LoopCredit | null;
  reasons?: LoopCreditReason[];
  /** The checked concept's name. */
  concept: string;
  before?: LoopLearnerState | null;
  after?: LoopLearnerState | null;
  /** A confident miss: the next step waits while the student reads (W2.5). */
  held: boolean;
}) {
  const yes = verdict === "correct";
  const credited = yes ? creditLine(credit, reasons, concept) : null;
  const skill = skillChangeLine(concept, before, after);
  const line = credited ?? (!yes && held ? VERDICT_V2_COPY.sure : null);
  const m = useMotionPresets();
  return (
    <motion.div {...m.fade} data-testid="loop-verdict" data-verdict={verdict} data-credit={yes ? credit ?? undefined : undefined}
      className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <Chip variant={yes ? "accent" : "err"}>{verdictTitle(verdict, credit, reasons)}</Chip>
        {skill && <span className="text-md font-semibold" data-testid="loop-verdict-skill">{skill}</span>}
      </div>
      {line && (
        <p className="m-0 text-sm leading-normal text-text-muted" data-testid={credited ? "loop-verdict-credit" : "loop-verdict-sure"}>
          {line}
        </p>
      )}
    </motion.div>
  );
}

type VerdictState = { verdict: string; nodeId: string | null; credit?: LoopCredit | null; reasons?: LoopCreditReason[] };

/** The verdict LoopLearn shows over the feedback (its "Next up" is on Continue). */
export function VerdictSlot({ verdict, concept, before, after, held }: {
  verdict: VerdictState;
  concept: string | null;
  /** The learner state at submit, and now. */
  before: Record<string, LoopLearnerState>;
  after: Record<string, LoopLearnerState>;
  held: boolean;
}) {
  const node = verdict.nodeId;
  return (
    <VerdictCard verdict={verdict.verdict} credit={verdict.credit} reasons={verdict.reasons} concept={concept || "this concept"}
      before={node ? before[node] : null} after={node ? after[node] : null} held={held} />
  );
}
