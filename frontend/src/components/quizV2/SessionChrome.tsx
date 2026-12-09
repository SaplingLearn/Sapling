"use client";

/**
 * What sits above every question (spec §9.2): where the student is in the
 * quiz, and which concept this one is about.
 *
 * The Flashcards review's recipe (`flashcards/review`): a muted line that
 * says which question, and one thin bar under it. The bar animates its fill
 * rather than its box, so nothing below it moves.
 */

import React from "react";

import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import type { QuizV2Wager } from "@/lib/quizV2/types";

/**
 * §9.2: the three wagers, in the order their keyboard shortcuts run.
 *
 * There is deliberately NO stake text: a wager stakes nothing here. It is
 * the student's confidence, read as a signal.
 */
export const WAGERS: { value: QuizV2Wager; label: string; key: string }[] = [
  { value: "unsure", label: "Unsure", key: "1" },
  { value: "fairly", label: "Fairly sure", key: "2" },
  { value: "certain", label: "Certain", key: "3" },
];

/**
 * How far through: "Question 3 of 12" over a 6px bar.
 *
 * The bar is the session's own progress, not a verdict on the answers: a
 * student who got half wrong still filled it. The retry round is said once,
 * here: the line reads "Retry 1 of 3" and the bar takes the in-progress
 * colour.
 */
export function QuizProgress({
  position,
  done,
  total,
  retry = false,
  chip,
  className,
}: {
  /** The question the student is on, from 0. Defaults to `done`. */
  position?: number;
  /** How many are behind them: what the bar has filled. */
  done: number;
  total: number;
  /** The retry round counts its own questions, and says so. */
  retry?: boolean;
  /** The line's right end: the concept this question is about. */
  chip?: React.ReactNode;
  className?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const on = Math.min((position ?? done) + 1, total);
  const label = `${retry ? "Retry" : "Question"} ${on} of ${total}`;
  return (
    <div className={cn("flex flex-col gap-2", className)} data-testid="quiz-v2-progress">
      <div
        className="flex min-h-6 items-center justify-between gap-3 text-sm text-text-muted"
        data-testid="quiz-v2-meta"
      >
        {/* "0 of 7" read as a score; "Question 1 of 7" says which question
            you are ON, which is the thing a student is asking. */}
        <span className="whitespace-nowrap tabular-nums" data-testid="quiz-v2-progress-label">
          {label}
        </span>
        {chip}
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-bg-soft"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={label}
      >
        {/* The FILL is the runtime value, not the box: animating the
            container would move everything after it. */}
        <div
          className={cn(
            "h-full rounded-full transition-[width,background-color] duration-(--dur) ease-(--ease-out) motion-reduce:transition-none",
            retry ? "bg-state-progress" : "bg-brand-forest",
          )}
          style={{ width: `${pct}%` }}
          data-testid="quiz-v2-progress-fill"
        />
      </div>
    </div>
  );
}

/**
 * The concept a question is about, with its mastery colour as the graph
 * draws it. A dot AND the name: the colour is never the only signal.
 */
export function ConceptChip({ name, color }: { name: string; color?: string | null }) {
  return (
    <Chip
      className="max-w-3/5 min-w-0"
      title={name}
      data-testid="quiz-v2-concept"
      icon={
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-state-neutral"
          // Runtime: the concept's own mastery colour.
          style={color ? { background: color } : undefined}
        />
      }
    >
      <span className="truncate">{name}</span>
    </Chip>
  );
}

/** Where a question came from, in words. */
export function sourceLabel(
  kind: "material" | "catalog" | "general",
  docTitle?: string | null,
  locator?: string | null,
): string {
  if (kind === "material") return [docTitle, locator].filter(Boolean).join(", ") || "Your material";
  return kind === "catalog" ? "Course syllabus" : "General practice";
}
