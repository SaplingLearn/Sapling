"use client";

/**
 * Building your quiz (Phase 3 step 13; spec §6.1, §11).
 *
 * Generation takes long enough to need a screen. The handoff's
 * (`Quiz Session.dc.html`, 13.3) has three jobs, and only the first is
 * decoration:
 *
 * **Say what is happening, with a number.** Four steps arrive as SSE frames
 * and each carries its own detail ("9 concepts", "12 questions"). A
 * progress bar with no counts is a spinner wearing a costume; the counts are
 * what tell a student the thing is alive.
 *
 * **Teach something while they wait.** The tips card is a real study tip,
 * tagged by where it came from — not a loading message dressed up. A
 * student who reads one has not wasted the wait.
 *
 * **Never claim a step that has not happened.** The steps are driven by the
 * server's frames, not by a timer, so the screen cannot say "Checking
 * answers" while the writer is still running. A progress animation that
 * runs ahead of the work is how a stall becomes a lie.
 */

import React from "react";

import { cn } from "@/lib/cn";
import { quizStyles as q } from "./kit";

/** §6.1's four steps, in order, with the handoff's labels. */
export const STEPS = [
  { key: "read", label: "Reading slides and notes" },
  { key: "concepts", label: "Finding key concepts" },
  { key: "write", label: "Writing questions" },
  { key: "check", label: "Checking answers" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

export function stepIndex(step: string | null): number {
  const i = STEPS.findIndex((s) => s.key === step);
  return i;
}

/**
 * How far along, 0..1.
 *
 * A step that has ARRIVED counts as done — the frame is sent after its work,
 * so "Writing questions · 12 questions" means twelve questions exist. The
 * bar therefore never shows progress the server has not actually made.
 */
export function progressOf(step: string | null): number {
  const i = stepIndex(step);
  return i < 0 ? 0 : (i + 1) / STEPS.length;
}

export interface Tip {
  tag: string;
  text: string;
}

/** How long a tip holds before the next one. Long enough to read. */
export const TIP_MS = 7000;

export function useRotatingTip(tips: Tip[], enabled = true): Tip | null {
  const [index, setIndex] = React.useState(0);
  React.useEffect(() => {
    if (!enabled || tips.length < 2) return undefined;
    const id = window.setInterval(() => setIndex((i) => i + 1), TIP_MS);
    return () => window.clearInterval(id);
  }, [enabled, tips.length]);
  return tips.length > 0 ? tips[index % tips.length] : null;
}

export interface QuizV2LoadingProps {
  /** The latest step key from the SSE stream, or null before the first. */
  step: string | null;
  /** Its detail ("9 concepts"), straight from the frame. */
  detail?: string | null;
  tips?: Tip[];
  /** "From Lecture 7 · Cell Division". */
  source?: string;
  courseLabel?: string;
  title?: string;
  onLeave?: () => void;
  /** Off in tests and under `prefers-reduced-motion`. */
  rotateTips?: boolean;
}

export function QuizV2Loading({
  step,
  detail,
  tips = [],
  source,
  courseLabel,
  title,
  onLeave,
  rotateTips = true,
}: QuizV2LoadingProps) {
  const reached = stepIndex(step);
  const tip = useRotatingTip(tips, rotateTips);
  const pct = Math.round(progressOf(step) * 100);

  return (
    <div className={cn("flex flex-col gap-6 py-10", q.column)} data-testid="quiz-v2-loading">
      {(courseLabel || title || onLeave) && (
        <header className="flex items-center gap-3">
          {courseLabel && <span className="text-md text-text-muted">{courseLabel}</span>}
          {title && <span className="text-md font-medium text-text">{title}</span>}
          {onLeave && (
            <button
              type="button"
              onClick={onLeave}
              aria-label="Leave session"
              className="ml-auto rounded-xs px-1.5 text-md text-text-muted hover:bg-bg-subtle"
              data-testid="quiz-v2-loading-leave"
            >
              ×
            </button>
          )}
        </header>
      )}

      <div
        // One live region for the whole thing, so a screen reader hears
        // "Finding key concepts, 9 concepts" once per step rather than a
        // new announcement for every element that re-renders.
        aria-busy="true"
        aria-live="polite"
        className="flex flex-col gap-8"
      >
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-3xl text-text" data-testid="quiz-v2-loading-title">
            Building your quiz
          </h1>
          {source && (
            <p className="text-base text-text-muted" data-testid="quiz-v2-loading-source">
              {source}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <span className="text-md text-text" data-testid="quiz-v2-loading-status">
              {reached < 0 ? "Getting started" : STEPS[reached].label}
              {detail && <span className="ml-1.5 text-text-muted">· {detail}</span>}
            </span>
            <span className="text-xs tabular-nums text-text-muted">{pct}%</span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-xs bg-bg-subtle"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Building your quiz"
          >
            <span
              className="block h-full rounded-xs bg-accent transition-[width] duration-500"
              // Runtime: how far the server has actually got.
              style={{ width: `${pct}%` }}
              data-testid="quiz-v2-loading-bar"
            />
          </div>
          <ol className="flex flex-col gap-1.5">
            {STEPS.map((s, i) => {
              const done = i <= reached;
              return (
                <li
                  key={s.key}
                  className={cn(
                    "flex items-center gap-2 text-md",
                    done ? "text-text" : "text-text-dim",
                  )}
                  data-testid={`quiz-v2-step-${s.key}`}
                  data-done={done ? true : undefined}
                >
                  <span aria-hidden="true" className={done ? "text-accent" : "text-text-dim"}>
                    {done ? "✓" : "·"}
                  </span>
                  {s.label}
                </li>
              );
            })}
          </ol>
        </div>

        {/* A card, not a banner (plan step 13): a banner reads as a warning,
            and this is the opposite — something worth reading. */}
        {tip && (
          <aside
            className="flex flex-col gap-1 rounded-md border border-border bg-bg-panel p-3"
            data-testid="quiz-v2-tip"
          >
            <span className="text-xs uppercase tracking-wide text-text-muted">Tip · {tip.tag}</span>
            <p className="text-md leading-6 text-text">{tip.text}</p>
          </aside>
        )}
      </div>
    </div>
  );
}
