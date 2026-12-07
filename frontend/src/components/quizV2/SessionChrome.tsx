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

import { cn } from "@/lib/cn";

import { Pill, quizStyles as s } from "./kit";
import type { Pace } from "@/lib/quizV2/stopwatch";
import { format } from "@/lib/quizV2/stopwatch";
import { useCountTo } from "@/lib/quizV2/useCountTo";
import type { QuizV2Wager } from "@/lib/quizV2/types";

/**
 * §9.2: the three wagers, in the order their keyboard shortcuts run.
 *
 * Labels are the design handoff's, verbatim. There is deliberately NO
 * stake text: the design prints "+10 / −5" and friends beside each
 * label, but those numbers describe the OLD per-answer XP rules, and
 * handoff §6.4 says not to show them until the owner writes new copy for
 * mastery XP. The caption under the track carries the only line there is
 * — "Set before you check".
 */
export const WAGERS: { value: QuizV2Wager; label: string; key: string }[] = [
  { value: "unsure", label: "Unsure", key: "1" },
  { value: "fairly", label: "Fairly sure", key: "2" },
  { value: "certain", label: "Certain", key: "3" },
];

/**
 * How far through (`Quiz Simulation.dc.html`, the 76px header).
 *
 * A 16px pill, not a hairline: it is the one thing on the header that says
 * "you are getting somewhere", and the simulation gives it the same solid
 * language as the buttons — an inner highlight along the top of the fill
 * and a darker lip at its foot — so it reads as a filling vessel rather
 * than a page-load bar.
 *
 * It greens as it goes. The colour is the session's own progress, not a
 * verdict on the answers: a student who got half wrong still filled the
 * bar, and recolouring it by score would be the chrome marking their work.
 */
export function QuizProgress({
  position,
  done,
  total,
  retry = false,
  className,
}: {
  /** The question the student is on, from 0. Defaults to `done`. */
  position?: number;
  /** How many are behind them: what the bar has filled. */
  done: number;
  total: number;
  /** The retry round counts its own questions, and says so (:1492). */
  retry?: boolean;
  className?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const on = Math.min((position ?? done) + 1, total);
  const label = `${retry ? "Retry" : "Question"} ${on} of ${total}`;
  return (
    <div className={cn("flex min-w-0 items-center gap-3.5", className)} data-testid="quiz-v2-progress">
      <div
        className={cn("flex-1", s.progressTrack)}
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={label}
      >
        {/* The FILL is the runtime value, not the box: animating the
            container would move everything after it. */}
        <div
          // One green all the way, and the retry round's own amber
          // (`progColor`, :1492). It is the session's progress, not a
          // verdict, so it does not change colour when it is full.
          className={cn(s.progressFill, retry ? "bg-state-progress" : "bg-quiz-progress")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {/* The same words the label speaks. "0 of 7" read as a score; the
          design's "Question 1 of 28" says which question you are ON, which
          is the thing a student is actually asking. */}
      <span className="text-md font-semibold whitespace-nowrap text-text-dim">{label}</span>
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
 * The session clock (§9.5), as the simulation draws it: a small stopwatch
 * glyph, the time in bold, a steady-width pace word beside it, and two
 * 28px icon buttons — pause/resume and hide.
 *
 * **Hidden is not paused.** A student who does not want to watch a clock
 * still spent the time, and §9.5 records it either way; hiding only stops
 * it being a thing on screen. Hidden collapses to one "Show stopwatch"
 * button rather than dashes, because dashes read as a clock that broke.
 *
 * The whole cluster is a fixed 200px and the digits are `tabular-nums`, so
 * nothing in the header moves as the seconds run.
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
  const iconBtn =
    "grid size-7 shrink-0 place-items-center rounded-sm text-ink-500 hover:bg-bg-subtle";
  if (hidden) {
    return (
      <span
        className={cn("inline-flex w-50 shrink-0 items-center gap-2", className)}
        data-testid="quiz-v2-stopwatch"
      >
        <button
          type="button"
          onClick={onToggleHidden}
          data-testid="quiz-v2-stopwatch-show"
          className="-ml-2.5 inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-md font-semibold whitespace-nowrap text-text hover:bg-bg-subtle"
        >
          <StopwatchGlyph />
          Show stopwatch
        </button>
      </span>
    );
  }
  return (
    <span
      className={cn("inline-flex w-50 shrink-0 items-center gap-2", className)}
      data-testid="quiz-v2-stopwatch"
    >
      <span
        role="timer"
        aria-label={paused ? "Stopwatch, paused" : "Stopwatch"}
        aria-live="off"
        className="inline-flex items-center gap-2 tabular-nums whitespace-nowrap text-text"
      >
        <StopwatchGlyph />
        <span className="text-[15px] font-bold" data-testid="quiz-v2-stopwatch-time">
          {format(elapsedMs)}
        </span>
        {/* Fixed width: the pace word changing must not shuffle the buttons. */}
        <span className={cn("inline-block w-12 text-md", PACE_TONE[pace])}>{PACE_WORD[pace]}</span>
      </span>
      <span className="inline-flex items-center gap-0.5">
        <button
          type="button"
          onClick={onTogglePaused}
          className={iconBtn}
          aria-label={paused ? "Resume stopwatch" : "Pause stopwatch"}
          title={paused ? "Resume stopwatch" : "Pause stopwatch"}
          data-testid="quiz-v2-stopwatch-pause"
        >
          {paused ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleHidden}
          className={iconBtn}
          aria-label="Hide stopwatch"
          title="Hide stopwatch"
          data-testid="quiz-v2-stopwatch-hide"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          </svg>
        </button>
      </span>
    </span>
  );
}

/** The stopwatch's own glyph: a crown button and a hand, not a wall clock —
 *  this measures a stretch of effort, not the time of day. */
function StopwatchGlyph() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="14" r="8" />
      <path d="M12 10v4l2.5 2" />
      <path d="M10 2h4M12 2v4" />
    </svg>
  );
}

/** The pace word beside the time. "Over" is not an error — a student who is
 *  thinking carefully is doing the right thing — so it never goes red. */
const PACE_WORD: Record<Pace, string> = {
  ahead: "ahead",
  "on-track": "on pace",
  over: "over",
};

/**
 * §9.4: the student's XP total, and what the last answer just changed
 * (`Quiz Simulation.dc.html`, the header's right cluster).
 *
 * A gold star and the running total. The delta does not sit beside the
 * number as a second figure — it RISES OFF it and fades (`qs-float`), so
 * the thing the student reads a second later is their new total rather
 * than an arithmetic problem. Earning is the loud event; the record of it
 * is quiet.
 *
 * `enabled: false` renders NOTHING — the `mastery_xp` flag is off, and a
 * chip reading "0 XP" would tell a student they earned nothing rather than
 * that the feature is not on for them.
 *
 * A negative delta is grey, never red: XP going down is decay or a wrong
 * answer, both normal, and alarm styling would make a working system look
 * broken. The float is `aria-hidden` and the total carries the announcement:
 * a screen reader should hear "1,240 XP", not a number that flies past.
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
  // Counts to the new total, down as well as up (handoff §6.3).
  const shown = useCountTo(total);
  if (!enabled) return null;
  const showsDelta = typeof delta === "number" && delta !== 0;
  return (
    <span
      className={cn("relative inline-flex items-center gap-1.5 whitespace-nowrap", className)}
      data-testid="quiz-v2-xp"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0 text-xp-gold">
        <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" fill="currentColor" />
      </svg>
      <span className="text-base font-bold tracking-[-0.02em] tabular-nums">
        {shown.toLocaleString()} XP
      </span>
      {showsDelta ? (
        <span
          aria-hidden="true"
          data-testid="quiz-v2-xp-delta"
          className={cn(
            "pointer-events-none absolute right-0 -top-1 text-lg font-extrabold whitespace-nowrap",
            delta > 0 ? "text-accent" : "text-text-dim",
            s.float,
          )}
          // Re-mount on each award, so the float replays rather than
          // sitting finished at the end of its keyframes.
          key={`${total}:${delta}`}
        >
          {delta > 0 ? `+${delta}` : delta}
        </span>
      ) : null}
    </span>
  );
}

/**
 * §9.2: how sure are you? Required before Check in the main round.
 *
 * Three raised keys (`Quiz Simulation.dc.html`). The chosen one LIFTS
 * rather than pressing down, so "picked" and "being clicked" never look
 * alike. The design prints an XP stake on each key; handoff §6.4 withholds
 * that copy, so the label stands alone.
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
      className={cn("flex flex-wrap items-center gap-2.5", className)}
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
              "inline-flex h-12 items-center gap-2.5 rounded-md border-[1.5px] px-4 text-base",
              s.raised,
              selected
                ? cn("border-accent bg-sap-100 text-accent [--raise:var(--raise-accent)]", s.lifted)
                : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)] hover:border-border-strong",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <span className="font-bold">{wager.label}</span>
            <kbd
              className={cn(
                "grid size-5 place-items-center rounded-xs border text-2xs font-semibold",
                selected ? "border-accent/40 text-accent" : "border-border text-text-dim",
              )}
            >
              {wager.key}
            </kbd>
          </button>
        );
      })}
    </div>
  );
}

/** Where a question came from, in the words the chip and the footer's
 *  source key both use. */
export function sourceLabel(
  kind: "material" | "catalog" | "general",
  docTitle?: string | null,
  locator?: string | null,
): string {
  if (kind === "material") return [docTitle, locator].filter(Boolean).join(", ") || "Your material";
  return kind === "catalog" ? "Course syllabus" : "General practice";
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
  const label = sourceLabel(kind, docTitle, locator);
  return (
    <Pill icon="art-doc" testid="quiz-v2-source" className={cn("text-ink-600", className)} title={label}>
      <span className="max-w-70 truncate">{label}</span>
    </Pill>
  );
}
