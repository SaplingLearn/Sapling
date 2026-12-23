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
  kind,
  chip,
  className,
}: {
  /** The question the student is on, from 0. Defaults to `done`. */
  position?: number;
  /** How many are behind them: the dots already filled. */
  done: number;
  total: number;
  /** The retry round counts its own questions, and says so. */
  retry?: boolean;
  /** The line's left end: what kind of question this is ("Data & graphs"). */
  kind?: React.ReactNode;
  /** Beside the kind: the concept this question is about. */
  chip?: React.ReactNode;
  className?: string;
}) {
  const on = Math.min((position ?? done) + 1, total);
  const label = `${retry ? "Retry" : "Question"} ${on} of ${total}`;
  return (
    <div
      className={cn("flex min-h-7 items-center justify-between gap-4", className)}
      data-testid="quiz-v2-progress"
    >
      <div className="flex min-w-0 items-center gap-2.5" data-testid="quiz-v2-meta">
        {kind && (
          <span className="truncate text-md font-semibold text-text" data-testid="quiz-v2-type-name">
            {kind}
          </span>
        )}
        {chip}
      </div>
      {/* A short bar per question, at the line's right end instead of one
          bar across the column. They shrink, never wrap, on a long quiz.
          The count beside them is the same thing in words. */}
      <div
        className="flex shrink-0 items-center gap-2.5"
        // One progressbar for a screen reader ("Question 2 of 5"); the dots
        // and the count inside it are its picture and are not read twice.
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={label}
      >
        <span className="flex max-w-72 items-center gap-1" data-testid="quiz-v2-progress-steps">
          {Array.from({ length: Math.max(0, total) }, (_, i) => (
            <span
              key={i}
              data-state={i < done ? "done" : i === on - 1 ? "current" : "todo"}
              className={cn(
                "h-1.5 w-6 min-w-1 shrink rounded-full transition-colors duration-(--dur) motion-reduce:transition-none",
                i < done
                  ? retry
                    ? "bg-state-progress"
                    : "bg-accent"
                  : i === on - 1
                    ? "bg-accent/35"
                    : "bg-border",
              )}
            />
          ))}
        </span>
        <span
          className="text-sm whitespace-nowrap text-text-muted tabular-nums"
          data-testid="quiz-v2-progress-label"
        >
          {retry ? "Retry " : ""}
          {on}/{total}
        </span>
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

/** Whose material a `material` item came from, when it has no title
 *  (Trov #172, F7). Never "Your material" for the course's slides or a
 *  classmate's upload: only the student's own notes or work are theirs. */
const MATERIAL_LABEL: Record<string, string> = {
  course_material: "Course material",
  catalog: "Course syllabus",
  your_notes: "Your notes",
  your_work: "Your work",
  class_upload: "Class material",
};

/** Where a question came from, in words. */
export function sourceLabel(
  kind: "material" | "catalog" | "general",
  docTitle?: string | null,
  locator?: string | null,
  materialKind?: string | null,
): string {
  if (kind === "material") {
    const named = [docTitle, locator].filter(Boolean).join(", ");
    if (named) return named;
    // An item written before its material's kind was recorded keeps the old
    // wording rather than guessing whose it was.
    return (materialKind && MATERIAL_LABEL[materialKind]) || "Your material";
  }
  return kind === "catalog" ? "Course syllabus" : "General practice";
}
