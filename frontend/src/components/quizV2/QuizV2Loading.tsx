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

import { useReducedMotion } from "framer-motion";
import React from "react";

import { cn } from "@/lib/cn";
import { QuizArt, quizStyles as q } from "./kit";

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
 * Generic tips for when the server sent none or after its own. The
 * prototype's list (`TIPS`, Quiz Simulation.dc.html:973) mixes five that
 * are about its demo course (BIO 201, meiosis) with seven that hold for
 * any course; only those seven are here, since a student in another course
 * must not be told about chromatids.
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

/** How long a tip holds before it fades (Sim:1035, `later(rot, 3000)`). */
export const TIP_MS = 3000;
/** The fade-out before the text swaps (Sim:1034). */
export const TIP_FADE_MS = 250;

/**
 * The tip on show, and whether it is fading out. Hold, fade, swap, repeat:
 * the same chain the prototype runs, so the period is hold + fade.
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

export function useRotatingTip(tips: Tip[], enabled = true): Tip | null {
  return useTipCycle(tips, enabled).tip;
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

/** "From Lectures 6 and 7" reads as "Reading Lectures 6 and 7" (Sim:1395). */
function readLabel(source?: string): string {
  const m = source ? /^From\s+(.+)$/.exec(source.trim()) : null;
  return m ? `Reading ${m[1]}` : STEPS[0].label;
}

export interface QuizV2LoadingProps {
  /** The latest step key from the SSE stream, or null before the first. */
  step: string | null;
  /** Its detail ("9 concepts", "3 of 12", "All verified"), straight from the frame. */
  detail?: string | null;
  /** Server tips; they go first, the generic ones follow. */
  tips?: Tip[];
  /** "From Lecture 7 · Cell Division". */
  source?: string;
  courseLabel?: string;
  title?: string;
  onLeave?: () => void;
  /** Off in tests; also off under `prefers-reduced-motion`. */
  rotateTips?: boolean;
  /**
   * Why the screen is up: before the first question exists, or (rarely)
   * mid-quiz when the next one is still being written. The prototype has no
   * copy for the second, so both read the same.
   */
  waiting?: "first" | "next";
}

const RULE = "border-border";

export function QuizV2Loading({
  step,
  detail,
  tips = [],
  source,
  courseLabel,
  title,
  onLeave,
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
  const current = states.indexOf("current");
  const label = (i: number) => (i === 0 ? readLabel(source) : STEPS[i].label);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-testid="quiz-v2-loading"
      data-waiting={waiting}
    >
      <header
        className={cn(
          "flex h-15 shrink-0 items-center gap-3.5 border-b px-6",
          RULE,
        )}
        data-testid="quiz-v2-loading-header"
      >
        {courseLabel && (
          <span className="text-[13px] text-text-muted">{courseLabel}</span>
        )}
        {title && (
          <span className="text-md font-semibold text-text">{title}</span>
        )}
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

      <div className="grid flex-1 place-items-center pb-16">
        <div
          // One live region for the whole thing, so a screen reader hears
          // each step once rather than a new announcement per element.
          aria-busy="true"
          className={cn("flex w-140 flex-col gap-8", !reduced && q.up)}
          data-testid="quiz-v2-loading-card"
        >
          <div className="flex flex-col gap-2">
            <h1
              className="font-serif text-[40px] leading-[1.15] font-medium tracking-[-0.01em] text-text"
              data-testid="quiz-v2-loading-title"
            >
              Building your quiz
            </h1>
            {source && (
              <span
                className="text-base text-text-muted"
                data-testid="quiz-v2-loading-source"
              >
                {source}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2.5">
            <div
              className="h-3 overflow-hidden rounded-full bg-bg-soft"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label="Building your quiz"
            >
              <div
                className={cn(
                  "h-full rounded-full bg-accent",
                  !reduced &&
                    "transition-[width] duration-700 ease-[cubic-bezier(.4,0,.2,1)]",
                )}
                // Runtime: how far the server has actually got.
                style={{ width: `${pct}%` }}
                data-testid="quiz-v2-loading-bar"
              />
            </div>
            <div className="flex justify-between text-md text-text-muted">
              <span
                role="status"
                className="font-semibold text-text-dim"
                data-testid="quiz-v2-loading-status"
              >
                {finished
                  ? "Ready. Starting your quiz…"
                  : `${label(Math.max(current, 0))}…`}
              </span>
              <span data-testid="quiz-v2-loading-pct">{pct}%</span>
            </div>
          </div>

          <ol className={cn("flex flex-col border-t", RULE)}>
            {STEPS.map((s, i) => {
              const state = states[i];
              const showDetail =
                detail && i === Math.max(reached, 0) && state !== "pending";
              return (
                <li
                  key={s.key}
                  className={cn(
                    "flex items-center gap-4 border-b py-4 transition-opacity duration-400",
                    RULE,
                    state === "pending" && "opacity-50",
                  )}
                  data-testid={`quiz-v2-step-${s.key}`}
                  data-state={state}
                  data-done={state === "done" ? true : undefined}
                  aria-current={state === "current" ? "step" : undefined}
                >
                  <StepMark state={state} reduced={reduced} />
                  <span
                    className={cn(
                      "flex-1 text-[17px]",
                      state === "current" ? "font-semibold" : "font-normal",
                    )}
                  >
                    {label(i)}
                  </span>
                  <span
                    className="text-md text-text-muted"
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
            className="flex min-h-19 items-start gap-2.5"
            data-testid="quiz-v2-tip"
          >
            <QuizArt name="bulb" size={18} className="mt-px text-info" />
            {tip && (
              <div
                className={cn(
                  "flex min-w-0 flex-1 flex-col gap-1",
                  !reduced && "transition-opacity duration-250",
                  fading && "opacity-0",
                )}
                data-testid="quiz-v2-tip-body"
              >
                <span className="text-[13px] font-semibold text-text-dim">
                  {tip.tag === "Tip" ? "Tip" : `Tip · ${tip.tag}`}
                </span>
                <p
                  className="m-0 text-[15px] leading-normal text-text-dim"
                  data-testid="quiz-v2-tip-text"
                >
                  {tip.text}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The 28px slot the three marks share, so the labels line up (Sim:163-168). */
function StepMark({ state, reduced }: { state: StepState; reduced: boolean }) {
  return (
    <span
      className="grid size-7 shrink-0 place-items-center"
      aria-hidden="true"
    >
      {state === "done" && (
        <span
          className={cn(
            "grid size-7 place-items-center rounded-full bg-accent text-accent-fg",
            !reduced && q.sq,
          )}
          data-testid="quiz-v2-step-mark-done"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M3 7.2l2.6 2.6L11 4.4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
      {state === "current" && (
        <span
          className={cn(
            "size-6 rounded-full border-[3px] border-accent-soft border-t-accent",
            !reduced && cn(q.spin, "[animation-duration:800ms]"),
          )}
          // The prototype's spinner turns in .8s; the shared one is .9s.
          data-testid="quiz-v2-step-mark-current"
        />
      )}
      {state === "pending" && (
        <span
          className="size-5.5 rounded-full border-2 border-border-strong"
          data-testid="quiz-v2-step-mark-pending"
        />
      )}
    </span>
  );
}
