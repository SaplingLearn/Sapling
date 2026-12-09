"use client";

/**
 * Building your quiz (spec §6.1, §11).
 *
 * Generation takes long enough to need a screen. It stands in the session
 * frame's column like every other state, top-aligned, so nothing jumps when
 * the first question arrives: the progress line and its bar are where the
 * question's will be, and the step list is where its card will be.
 *
 * **Say what is happening, with a number.** Four steps arrive as SSE frames
 * and each carries its own detail ("9 concepts", "12 questions"). A
 * progress bar with no counts is a spinner wearing a costume; the counts are
 * what tell a student the thing is alive.
 *
 * **Teach something while they wait.** The tip is a real study tip, tagged
 * by where it came from, not a loading message dressed up.
 *
 * **Never claim a step that has not happened.** The steps are driven by the
 * server's frames, not by a timer, so the screen cannot say "Checking
 * answers" while the writer is still running.
 *
 * The track is the study guide's (`studyGuide/reader/GenerationBanner`): a
 * `status` over a 10px bar that fills in the brand green.
 */

import { useReducedMotion } from "framer-motion";
import React from "react";

import { Icon } from "@/components/Icon";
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

/** "3 of 12": the write step's running count, one per verified question. */
const COUNT_OF = /^\s*(\d+)\s+of\s+(\d+)\s*$/;

/**
 * How far along, 0..1.
 *
 * A step that has ARRIVED is the one being worked on, not one that is
 * finished: only the steps before it are done, and the bar is the quarters
 * those fill. Inside the write step the bar follows the count the server
 * sends ("3 of 12" is three twelfths of that quarter); a count that reads
 * "12 questions" means writing is over, and the check frame fills the rest.
 * So the bar never shows progress the server has not made, and it only ever
 * goes up for read, concepts, write "1 of N" ... "N questions", check.
 */
export function progressOf(
  step: string | null,
  detail?: string | null,
): number {
  const i = stepIndex(step);
  if (i < 0) return 0;
  const last = STEPS.length - 1;
  if (i >= last) return 1;
  let within = 0;
  if (STEPS[i].key === "write" && detail) {
    const m = COUNT_OF.exec(detail);
    if (!m) within = 1;
    else {
      const total = Number(m[2]);
      within = total > 0 ? Math.min(Number(m[1]) / total, 1) : 0;
    }
  }
  return (i + within) / STEPS.length;
}

export interface Tip {
  tag: string;
  text: string;
}

/**
 * Generic tips for when the server sent none or after its own: ones that
 * hold for any course.
 */
export const DEFAULT_TIPS: Tip[] = [
  {
    tag: "Test strategy",
    text: "On long questions, read the last sentence first so you know what you're looking for.",
  },
  {
    tag: "Test strategy",
    text: "For explain questions, name the concept, then give the cause and the effect. Graders look for all three.",
  },
  {
    tag: "Test strategy",
    text: "Stuck? Skip it and come back. One hard question shouldn't cost you three easy ones.",
  },
  {
    tag: "Test strategy",
    text: "Cross out choices you know are wrong before you pick. It turns a guess into a better guess.",
  },
  {
    tag: "Test strategy",
    text: "Watch for words like always, never and only in answer choices. They're often the wrong ones.",
  },
  {
    tag: "Study habit",
    text: "Missed questions come back later in the session, so mistakes here are practice, not a grade.",
  },
  {
    tag: "Study habit",
    text: "Three short sessions this week will stick better than one long one the night before.",
  },
];

/** How long a tip holds before it fades. */
export const TIP_MS = 3000;
/** The fade-out before the text swaps. */
export const TIP_FADE_MS = 250;

/**
 * The tip on show, and whether it is fading out. Hold, fade, swap, repeat:
 * the period is hold + fade.
 */
function useTipCycle(
  tips: Tip[],
  enabled: boolean,
): { tip: Tip | null; fading: boolean } {
  const [index, setIndex] = React.useState(0);
  const [fading, setFading] = React.useState(false);
  React.useEffect(() => {
    if (!enabled || tips.length < 2) return undefined;
    let hold = 0;
    let fade = 0;
    const rotate = () => {
      setFading(true);
      fade = window.setTimeout(() => {
        setIndex((i) => i + 1);
        setFading(false);
        hold = window.setTimeout(rotate, TIP_MS);
      }, TIP_FADE_MS);
    };
    hold = window.setTimeout(rotate, TIP_MS);
    return () => {
      window.clearTimeout(hold);
      window.clearTimeout(fade);
      setFading(false);
    };
  }, [enabled, tips.length]);
  return { tip: tips.length > 0 ? tips[index % tips.length] : null, fading };
}

/** What each row is: before the latest step done, the latest current. */
export type StepState = "done" | "current" | "pending";

export function stepStates(step: string | null): StepState[] {
  const latest = stepIndex(step);
  // The check frame is the last thing the server does: everything is done.
  const finished = latest === STEPS.length - 1;
  // Before the first frame the first step is the one under way.
  const now = Math.max(latest, 0);
  return STEPS.map((_, i) =>
    finished || i < now ? "done" : i === now ? "current" : "pending",
  );
}

export interface QuizV2LoadingProps {
  /** The latest step key from the SSE stream, or null before the first. */
  step: string | null;
  /** Its detail ("9 concepts", "3 of 12", "All verified"), straight from the frame. */
  detail?: string | null;
  /** Server tips; they go first, the generic ones follow. */
  tips?: Tip[];
  /** Off in tests; also off under `prefers-reduced-motion`. */
  rotateTips?: boolean;
  /**
   * Why the screen is up: before the first question exists, or (rarely)
   * mid-quiz when the next one is still being written. Both read the same.
   */
  waiting?: "first" | "next";
}

export function QuizV2Loading({
  step,
  detail,
  tips = [],
  rotateTips = true,
  waiting = "first",
}: QuizV2LoadingProps) {
  const reduced = Boolean(useReducedMotion());
  const states = stepStates(step);
  const reached = stepIndex(step);
  const finished = reached === STEPS.length - 1;
  const allTips = React.useMemo(() => [...tips, ...DEFAULT_TIPS], [tips]);
  const { tip, fading } = useTipCycle(allTips, rotateTips && !reduced);
  const pct = Math.round(progressOf(step, detail) * 100);
  const current = Math.max(states.indexOf("current"), 0);

  return (
    <div
      aria-busy="true"
      className="flex flex-col gap-4"
      data-testid="quiz-v2-loading"
      data-waiting={waiting}
    >
      <div className="flex flex-col gap-2" data-testid="quiz-v2-loading-card">
        <div className="flex min-h-6 items-center justify-between gap-3 text-sm text-text-muted">
          {/* One live region, so a screen reader hears each step once. The
              step is named again in the list below for a reader who looks;
              here it is the words the bar stands for. */}
          <span role="status" className="font-semibold text-text" data-testid="quiz-v2-loading-title">
            Building your quiz
            <span className="sr-only" data-testid="quiz-v2-loading-status">
              {finished ? ". Ready. Starting your quiz…" : `. ${STEPS[current].label}…`}
            </span>
          </span>
          <span className="tabular-nums" data-testid="quiz-v2-loading-pct">
            {pct}%
          </span>
        </div>
        <div
          className="h-2.5 overflow-hidden rounded-full bg-sap-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label="Building your quiz"
        >
          <div
            className={cn(
              "h-full rounded-full bg-brand-forest",
              !reduced && "transition-[width] duration-(--dur-slower) ease-(--ease)",
            )}
            // Runtime: how far the server has actually got.
            style={{ width: `${pct}%` }}
            data-testid="quiz-v2-loading-bar"
          />
        </div>
      </div>

      <ol className="card m-0 flex list-none flex-col px-6 py-2 max-md:px-4">
        {STEPS.map((s, i) => {
          const state = states[i];
          const showDetail = detail && i === Math.max(reached, 0) && state !== "pending";
          return (
            <li
              key={s.key}
              className="flex items-center gap-3 border-b border-border py-3 last:border-b-0"
              data-testid={`quiz-v2-step-${s.key}`}
              data-state={state}
              data-done={state === "done" ? true : undefined}
              aria-current={state === "current" ? "step" : undefined}
            >
              <StepMark state={state} reduced={reduced} />
              <span
                className={cn(
                  "flex-1 text-base",
                  state === "current" && "font-semibold text-text",
                  state === "done" && "text-text",
                  state === "pending" && "text-text-muted",
                )}
              >
                {s.label}
              </span>
              <span
                className="text-sm text-text-muted tabular-nums"
                data-testid={`quiz-v2-step-detail-${s.key}`}
              >
                {showDetail ? detail : ""}
              </span>
            </li>
          );
        })}
      </ol>

      <div
        role="note"
        aria-live="polite"
        // The tallest tip's height, held: a shorter one must not move the
        // page as they turn over.
        className="flex min-h-16 items-start gap-2.5 px-1"
        data-testid="quiz-v2-tip"
      >
        <span className="mt-0.5 shrink-0 text-info">
          <Icon name="art-bulb" size={16} />
        </span>
        {tip && (
          <div
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-1",
              !reduced && "transition-opacity duration-(--dur)",
              fading && "opacity-0",
            )}
            data-testid="quiz-v2-tip-body"
          >
            <span className="label-micro">{tip.tag === "Tip" ? "Tip" : `Tip · ${tip.tag}`}</span>
            <p className="m-0 text-base leading-normal text-text-dim" data-testid="quiz-v2-tip-text">
              {tip.text}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/** The 24px slot the three marks share, so the labels line up. */
function StepMark({ state, reduced }: { state: StepState; reduced: boolean }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
      {state === "done" && (
        <span
          className={cn(
            "grid size-6 place-items-center rounded-full bg-brand-forest text-accent-fg",
            !reduced && q.sq,
          )}
          data-testid="quiz-v2-step-mark-done"
        >
          <Icon name="art-check" size={12} />
        </span>
      )}
      {state === "current" && (
        <span
          className={cn(
            "size-5 rounded-full border-2 border-sap-100 border-t-brand-forest",
            !reduced && q.spin,
          )}
          data-testid="quiz-v2-step-mark-current"
        />
      )}
      {state === "pending" && (
        <span
          className="size-4.5 rounded-full border-2 border-border-strong"
          data-testid="quiz-v2-step-mark-pending"
        />
      )}
    </span>
  );
}
