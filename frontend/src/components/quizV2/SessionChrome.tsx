"use client";

/**
 * The frame around every question (Phase 3 step 3; spec §9.2, §9.5).
 *
 * Progress, the stopwatch, the XP chip and the wager bar. They live together
 * because they share one rule that is easy to break separately: **the frame
 * must not move.** A student answering a question should never have the
 * layout shift under them, so the stopwatch keeps its width when hidden or
 * paused, the XP chip reserves nothing when the flag is off (it is absent,
 * not empty), and the progress bar animates its fill rather than its box.
 */

import React from "react";

import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import type { Pace } from "@/lib/quizV2/stopwatch";
import { format } from "@/lib/quizV2/stopwatch";
import type { QuizV2Wager } from "@/lib/quizV2/types";

/**
 * §9.2: the three wagers, in the order their keyboard shortcuts run.
 *
 * Labels and stakes are the design handoff's, verbatim (`Quiz Shell.dc.html`
 * `WAGERS`). The stakes matter: a wager with no stated consequence is a
 * question a student answers at random, and the whole point of asking is a
 * confidence signal worth calibrating against (A127).
 */
export const WAGERS: { value: QuizV2Wager; label: string; stake: string; key: string }[] = [
  { value: "unsure", label: "Unsure", stake: "No bonus, no loss", key: "1" },
  { value: "fairly", label: "Fairly sure", stake: "+10 / −5", key: "2" },
  { value: "certain", label: "Certain", stake: "+25 / −15", key: "3" },
];

export function QuizProgress({
  done,
  total,
  className,
}: {
  done: number;
  total: number;
  className?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className={cn("flex items-center gap-2", className)} data-testid="quiz-v2-progress">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-xs bg-bg-subtle"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`Question ${Math.min(done + 1, total)} of ${total}`}
      >
        {/* The FILL is the runtime value, not the box: animating the
            container would move everything after it. */}
        <div
          className="h-full rounded-xs bg-accent transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-text-muted">
        {done}/{total}
      </span>
    </div>
  );
}

const PACE_TONE: Record<Pace, string> = {
  ahead: "text-text-muted",
  "on-track": "text-text-muted",
  // Not red: being over the suggested time is not an error, and alarm
  // styling on a student who is thinking carefully is the wrong message.
  over: "text-text-dim",
};

/**
 * §9.5. Hiding and pausing are different things and look different:
 * hidden still counts, paused does not.
 *
 * The digits are `tabular-nums` and the box has a `min-w`, so the width is
 * the same whether it reads 0:09, 10:00 or `--:--`.
 */
export function QuizStopwatch({
  elapsedMs,
  paused,
  hidden,
  pace,
  onToggleHidden,
  onTogglePaused,
  className,
}: {
  elapsedMs: number;
  paused: boolean;
  hidden: boolean;
  pace: Pace;
  onToggleHidden: () => void;
  onTogglePaused: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-1", className)} data-testid="quiz-v2-stopwatch">
      <button
        type="button"
        onClick={onToggleHidden}
        data-testid="quiz-v2-stopwatch-time"
        className="min-w-[4.5rem] rounded-xs px-1.5 py-0.5 text-right text-sm tabular-nums hover:bg-bg-subtle"
        aria-label={hidden ? "Show the timer" : "Hide the timer"}
        aria-live="off"
      >
        <span className={cn(PACE_TONE[pace], paused && "text-text-dim")}>
          {hidden ? "--:--" : format(elapsedMs)}
        </span>
      </button>
      <button
        type="button"
        onClick={onTogglePaused}
        className="rounded-xs px-1.5 py-0.5 text-xs text-text-muted hover:bg-bg-subtle"
        aria-label={paused ? "Resume the timer" : "Pause the timer"}
        data-testid="quiz-v2-stopwatch-pause"
      >
        {paused ? "Resume" : "Pause"}
      </button>
    </div>
  );
}

/**
 * §9.4: the student's XP total, and what the last answer changed.
 *
 * `enabled: false` renders NOTHING — the `mastery_xp` flag is off, and a
 * chip reading "0 XP" would tell a student they earned nothing rather than
 * that the feature is not on for them.
 *
 * A negative delta is grey, never red: XP going down is decay or a wrong
 * answer, both normal, and alarm styling would make a working system look
 * broken.
 */
export function QuizXpChip({
  total,
  delta,
  enabled,
  className,
}: {
  total: number;
  delta?: number;
  enabled: boolean;
  className?: string;
}) {
  if (!enabled) return null;
  const showsDelta = typeof delta === "number" && delta !== 0;
  return (
    <Chip variant="neutral" className={cn("tabular-nums", className)} data-testid="quiz-v2-xp">
      {total.toLocaleString()} XP
      {showsDelta ? (
        <span className={cn("ml-1", delta > 0 ? "text-accent" : "text-text-dim")}>
          {delta > 0 ? `+${delta}` : delta}
        </span>
      ) : null}
    </Chip>
  );
}

/**
 * §9.2: how sure are you? Required before Check in the main round.
 *
 * It is a `radiogroup` rather than three buttons so arrow keys move between
 * the options and a screen reader announces "2 of 3" — the keyboard
 * shortcuts (1/2/3) are a shortcut, not the only way in.
 */
export function QuizWagerBar({
  value,
  onChange,
  disabled,
  className,
}: {
  value: QuizV2Wager | null;
  onChange: (wager: QuizV2Wager) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="How sure are you?"
      aria-required="true"
      className={cn("flex items-center gap-1.5", className)}
      data-testid="quiz-v2-wager"
    >
      {WAGERS.map((wager) => {
        const selected = value === wager.value;
        return (
          <button
            key={wager.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(wager.value)}
            data-testid={`quiz-v2-wager-${wager.value}`}
            className={cn(
              "rounded-sm border px-2.5 py-1 text-sm transition-colors",
              selected
                ? "border-accent bg-accent/10 text-text"
                : "border-border text-text-muted hover:bg-bg-subtle",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            {wager.label}
            <span className="ml-1.5 text-2xs text-text-dim">{wager.stake}</span>
            <kbd className="ml-1.5 text-2xs text-text-dim">{wager.key}</kbd>
          </button>
        );
      })}
    </div>
  );
}

/** §6.2 step 4: where this question came from. A `general` item says so
 *  plainly rather than showing an empty chip, which reads as a citation
 *  that failed to load. */
export function QuizSourceChip({
  kind,
  docTitle,
  locator,
  className,
}: {
  kind: "material" | "catalog" | "general";
  docTitle?: string | null;
  locator?: string | null;
  className?: string;
}) {
  const label =
    kind === "material"
      ? [docTitle, locator].filter(Boolean).join(", ") || "Your material"
      : kind === "catalog"
        ? "Course syllabus"
        : "General practice";
  return (
    <Chip variant={kind === "material" ? "info" : "neutral"} className={className}>
      {label}
    </Chip>
  );
}
