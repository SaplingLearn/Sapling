"use client";

/**
 * The summary's two drawn pieces: the answer squares and a concept's meter.
 *
 * Split out of `QuizV2Summary` because each is a small drawing with one
 * rule of its own, and the summary's own job is the order they go in.
 *
 * Neither is decoration. A student reaching this screen has one question,
 * "did that work?", and each of these answers a different half of it: which
 * questions went how, and where each concept moved.
 */

import { motion, type Variants } from "framer-motion";
import React from "react";

import { ConceptNode } from "@/components/graph/ConceptNode";
import { Icon } from "@/components/Icon";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import { MOTION } from "@/lib/designTokens";
import { TIER_LABEL, tierFor } from "@/lib/graph/nodeStyle";
import { useMotionPresets } from "@/lib/motion";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

import { VerdictBadge } from "./kit";
import type { AnswerMark } from "./summary";

export type { AnswerMark } from "./summary";

/** How long the meters wait before they grow: the screen's own entrance
 *  (`--dur`), so a gain is seen arriving on a screen that is already there. */
export const SETTLE_MS = MOTION.duration.base * 1000;

/**
 * False until the screen's entrance is over, true after: a meter's gain is
 * drawn at nothing first so that its arrival is seen. Under reduced motion
 * there is nothing to wait for: it is true from the first paint, so a bar is
 * drawn at its final width and never transitions.
 */
export function useSettled(): boolean {
  const reduced = usePrefersReducedMotion();
  const [late, setLate] = React.useState(false);
  React.useEffect(() => {
    if (reduced) return undefined;
    const timer = window.setTimeout(() => setLate(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [reduced]);
  return reduced || late;
}

/** The app's verdict colours: green is right, amber is partly, red is wrong. */
const SQUARE: Record<AnswerMark, string> = {
  correct: "bg-positive text-text-on-fill",
  partial: "bg-warn text-text-on-fill",
  wrong: "bg-state-struggle text-text-on-fill",
  // An unanswered question is not a wrong one, and colouring it red would
  // tell a student they got something wrong that they never attempted.
  unanswered: "border border-border bg-bg-soft text-text-muted",
};

/** A fix in the retry round is the in-progress amber, so it never reads as a
 *  first-time right answer. */
const RETRY_CORRECT = "bg-state-progress text-text-on-fill";

const SQUARE_WORD: Record<AnswerMark, string> = {
  correct: "right",
  partial: "partly right",
  wrong: "wrong",
  unanswered: "not answered",
};

/**
 * Every question as one square, in the order they were asked.
 *
 * Reading twelve squares is faster than reading twelve rows, and the SHAPE
 * of the run is the thing a student actually wants: three wrong in a row
 * near the end is a different story from three scattered.
 *
 * The retry round sits after a divider rather than mixed in: those are
 * second attempts at questions already counted, and blending them would
 * let the quiz mark its own homework.
 *
 * Colour is never the only signal: each square carries a mark (a check, a
 * cross, a half-filled circle, or nothing for an unanswered one) and says
 * what it is on hover and to a screen reader.
 */
export function AnswerSquares({
  marks,
  retryMarks = [],
}: {
  marks: AnswerMark[];
  retryMarks?: AnswerMark[];
}) {
  // The house staggered list: the squares arrive in the order the questions
  // were asked, and all at once under reduced motion.
  const m = useMotionPresets();
  return (
    <motion.div
      role="group"
      aria-label="Your answers"
      className="flex flex-wrap items-center gap-1"
      data-testid="quiz-v2-squares"
      variants={m.list.container}
      initial="hidden"
      animate="shown"
    >
      {marks.map((mark, i) => (
        <Square key={i} mark={mark} n={i + 1} variants={m.list.item} />
      ))}
      {retryMarks.length > 0 && (
        <span aria-hidden="true" className="mx-1 w-px self-stretch bg-border-strong" />
      )}
      {retryMarks.map((mark, i) => (
        <Square key={`r${i}`} mark={mark} n={i + 1} variants={m.list.item} retry />
      ))}
    </motion.div>
  );
}

function Square({
  mark,
  n,
  variants,
  retry = false,
}: {
  mark: AnswerMark;
  n: number;
  variants: Variants;
  retry?: boolean;
}) {
  const label = `${retry ? "Retry " : "Question "}${n}: ${SQUARE_WORD[mark]}`;
  return (
    <motion.span
      role="img"
      aria-label={label}
      title={label}
      data-testid={`quiz-v2-square-${retry ? "retry-" : ""}${n}`}
      className={cn(
        "grid size-6 place-items-center rounded-xs",
        retry && mark === "correct" ? RETRY_CORRECT : SQUARE[mark],
      )}
      variants={variants}
    >
      {mark === "correct" && <Icon name="art-check" size={14} />}
      {mark === "wrong" && <Icon name="x" size={12} />}
      {mark === "partial" && (
        // The quiz's one half-filled circle, in the square's own ink.
        <VerdictBadge verdict="partial" size={14} className="text-current" />
      )}
    </motion.span>
  );
}

/**
 * One concept's meter, before and after.
 *
 * The bar is the house one (a 6px track) drawn in two pieces: where the
 * student WAS in the accent, what this quiz ADDED in a lighter green, so the
 * gain is visible as its own thing. A single bar sliding from 55% to 60%
 * shows a number changing; two segments show what the quiz was worth.
 *
 * 100% fills it completely (§9.5): a bar that never quite reaches the end
 * tells a mastered student they are not.
 *
 * `before` and `after` are the server's shown mastery, never computed here,
 * and the tier's name is the knowledge map's own (`tierFor`, `TIER_LABEL`).
 */
export function MasteryRow({
  name,
  before,
  after,
  leveled = false,
  conceptId,
  settled = true,
  testid,
}: {
  name: string;
  before: number;
  after: number;
  leveled?: boolean;
  /** Seeds the concept's blob; without it the row draws no blob. */
  conceptId?: string;
  /** False draws the gain at nothing, so it can grow into place. */
  settled?: boolean;
  testid?: string;
}) {
  const base = Math.max(0, Math.min(before, after));
  const gain = Math.max(0, after - before);
  const beforePct = Math.round(before * 100);
  const afterPct = Math.round(after * 100);
  const delta = Math.round((after - before) * 100);
  const tier = tierFor(after);
  return (
    <div className="flex flex-col gap-1.5 py-2" data-testid={testid}>
      <div className="flex items-center gap-2">
        {conceptId && (
          <ConceptNode
            size={20}
            mastery={after}
            tier={tier}
            courseColor="var(--sap-500)"
            nodeId={conceptId}
          />
        )}
        <span className="min-w-0 flex-1 truncate text-md font-semibold text-text">{name}</span>
        {leveled && (
          <Chip variant="accent" data-testid="quiz-v2-leveled">
            Leveled up
          </Chip>
        )}
        <span className="text-md font-semibold text-text tabular-nums">{afterPct}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${name}: ${beforePct}% to ${afterPct}%`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={afterPct}
        className="relative h-1.5 overflow-hidden rounded-full bg-bg-soft"
      >
        {/* Runtime: the two segments are the data. */}
        <span className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${base * 100}%` }} />
        <span
          className="absolute inset-y-0 bg-sap-300 transition-[width] duration-(--dur-slower) ease-(--ease-out)"
          style={{ left: `${base * 100}%`, width: settled ? `${gain * 100}%` : "0%" }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-sm text-text-muted">
        <span>
          {TIER_LABEL[tier]} · was {beforePct}%
        </span>
        {delta === 0 ? (
          // Owner decision (takeover §10b): a concept that did not move says
          // so, rather than leaving a gap that reads as a missing number.
          <Chip data-testid="quiz-v2-steady">Steady</Chip>
        ) : (
          <span
            // Never red: mastery going down is decay or a wrong answer,
            // both ordinary, and alarm styling teaches avoidance.
            className={cn(
              "font-semibold tabular-nums",
              delta > 0 ? "text-positive" : "text-text-muted",
            )}
          >
            {delta > 0 ? `+${delta} pts` : `−${-delta} pts`}
          </span>
        )}
      </div>
    </div>
  );
}
