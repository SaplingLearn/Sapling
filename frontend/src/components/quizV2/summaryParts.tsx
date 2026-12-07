"use client";

/**
 * The summary's four drawn pieces (`Quiz Simulation.dc.html`'s `isSummary`).
 *
 * Split out of `QuizV2Summary` because each is a small drawing with one
 * rule of its own, and the summary's own job is the order they go in.
 *
 * What they have in common is that none of them is decoration. A student
 * reaching this screen has one question — *did that work?* — and each of
 * these answers a different half of it: which questions went how, where
 * each concept moved, and where the time went.
 */

import React from "react";

import { ConceptNode } from "@/components/graph/ConceptNode";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { tierFor } from "@/lib/graph/nodeStyle";
import { useCountTo } from "@/lib/quizV2/useCountTo";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

import { quizStyles as s } from "./kit";
import type { AnswerMark, TimeBar } from "./summary";
import { clock, isOver } from "./summary";

export type { AnswerMark } from "./summary";

/** How long the screen has been in before the count-ups and bars start
 *  (the prototype's `sumReady`: 350ms after the swap). */
const SETTLE_MS = 350;

/**
 * False for the first 350ms on the summary, true after: the numbers and bars
 * are drawn at their start value first so that their arrival is seen.
 * Under reduced motion there is nothing to wait for: it is true from the
 * first paint, so a bar is drawn at its final width and never transitions.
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

/** The bars' own curve (`cubic-bezier(.3,1,.4,1)`). */
const BAR_EASE = "ease-[cubic-bezier(.3,1,.4,1)]";

const SQUARE: Record<AnswerMark, string> = {
  correct: "bg-state-mastery text-bg",
  partial: "bg-warn text-bg",
  wrong: "bg-state-struggle text-bg",
  // An unanswered question is not a wrong one, and colouring it red would
  // tell a student they got something wrong that they never attempted.
  unanswered: "bg-bg-soft text-text-muted",
};

const SQUARE_WORD: Record<AnswerMark, string> = {
  correct: "right",
  partial: "partly right",
  wrong: "wrong",
  unanswered: "not answered",
};

/**
 * Every question as one square, in the order they were asked.
 *
 * Reading twelve squares is faster than reading twelve rows, and the
 * SHAPE of the run is the thing a student actually wants — three wrong in
 * a row near the end is a different story from three scattered.
 *
 * The retry round sits after a divider rather than mixed in: those are
 * second attempts at questions already counted, and blending them would
 * let the quiz mark its own homework.
 */
export function AnswerSquares({
  marks,
  retryMarks = [],
  caption,
}: {
  marks: AnswerMark[];
  retryMarks?: AnswerMark[];
  caption?: string;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
        Your answers
      </span>
      <div className="flex max-w-114 flex-wrap items-center gap-1.5" data-testid="quiz-v2-squares">
        {marks.map((mark, i) => (
          <Square key={i} mark={mark} n={i + 1} index={i} />
        ))}
        {retryMarks.length > 0 && (
          <span aria-hidden="true" className="mx-1.5 w-px self-stretch bg-border-strong" />
        )}
        {retryMarks.map((mark, i) => (
          <Square key={`r${i}`} mark={mark} n={i + 1} index={marks.length + i} retry />
        ))}
      </div>
      {caption && (
        <span className="text-md text-text" data-testid="quiz-v2-squares-caption">
          {caption}
        </span>
      )}
    </div>
  );
}

/** A fix in the retry round is gold, so it never reads as a first-time
 *  right answer. */
const RETRY_CORRECT = "bg-xp-gold text-bg";

function Square({
  mark,
  n,
  index,
  retry = false,
}: {
  mark: AnswerMark;
  n: number;
  index: number;
  retry?: boolean;
}) {
  return (
    <span
      role="img"
      aria-label={`${retry ? "Retry " : "Question "}${n}: ${SQUARE_WORD[mark]}`}
      data-testid={`quiz-v2-square-${retry ? "retry-" : ""}${n}`}
      className={cn(
        "grid size-7.5 place-items-center rounded-md",
        retry && mark === "correct" ? RETRY_CORRECT : SQUARE[mark],
        s.sq,
      )}
      // Runtime: they land one after another, left to right, so the run
      // reads as the session replaying rather than appearing at once. The
      // retry squares carry on the same count.
      style={{ animationDelay: `${400 + index * 80}ms` }}
    >
      {mark === "correct" && <Icon name="art-check" size={14} />}
      {mark === "wrong" && <Icon name="x" size={12} />}
      {mark === "partial" && (
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2.5" />
          <path d="M12 2a10 10 0 0 0 0 20z" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}

export interface SummaryStat {
  /** A glyph from the icon set, or `path` for one the set does not have. */
  icon?: string;
  path?: string;
  value: string;
  label: string;
  tone?: "accent" | "info" | "warn";
  testid: string;
}

const STAT_TONE = {
  accent: "bg-sap-100 text-accent",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn-ink",
};

/** The three headline numbers, each behind its own glyph. */
export function SummaryStats({ stats }: { stats: SummaryStat[] }) {
  return (
    <div className="grid min-w-0 flex-1 grid-cols-3 gap-6">
      {stats.map((stat, i) => (
        <div
          key={stat.testid}
          className={cn("flex min-w-0 items-center gap-3.5", s.up)}
          data-testid={stat.testid}
          // Runtime: they arrive in order, after the squares have started.
          style={{ animationDelay: `${500 + i * 120}ms` }}
        >
          <span
            className={cn(
              "grid size-12 shrink-0 place-items-center rounded-full",
              STAT_TONE[stat.tone ?? "accent"],
            )}
          >
            {stat.path ? (
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={stat.path} />
              </svg>
            ) : (
              <Icon name={stat.icon ?? "art-check"} size={22} />
            )}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-serif text-[30px] leading-none font-semibold tracking-[-0.01em] tabular-nums">
              {stat.value}
            </span>
            <span className="text-sm leading-snug text-text-dim">{stat.label}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The session's net mastery XP, counting from nothing to its total.
 *
 * It is the NET of the session, so it can be zero or below: that still
 * counts and still shows, and nothing else on the screen changes. A loss is
 * neutral grey, never red (spec §9.2). A screen reader gets the final total
 * once rather than every step of the count.
 */
export function SummaryXp({ total, settled }: { total: number; settled: boolean }) {
  const shown = useCountTo(settled ? total : 0);
  const sign = total < 0 ? "\u2212" : "+";
  const grey = total <= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 font-serif text-[40px] leading-none font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums",
        grey && "text-text-muted",
      )}
      data-testid="quiz-v2-summary-xp"
    >
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={grey ? "text-text-muted" : "text-xp-gold"}
      >
        <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" fill="currentColor" />
      </svg>
      <span className="sr-only">{`${sign}${Math.abs(total)} XP`}</span>
      <span aria-hidden="true">{`${sign}${Math.abs(shown)} XP`}</span>
    </span>
  );
}

/**
 * One concept's meter, before and after.
 *
 * The bar is drawn in two pieces — where the student WAS in solid accent,
 * what this session ADDED in a lighter green — so the gain is visible as
 * its own thing. A single bar sliding from 55% to 60% shows a number
 * changing; two segments show what the session was worth.
 *
 * 100% fills it completely (§9.5): a bar that never quite reaches the end
 * tells a mastered student they are not.
 *
 * `before` and `after` are the server's shown mastery, never computed here.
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
  const delta = Math.round((after - before) * 100);
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_96px] items-center gap-x-6 border-b border-border py-4"
      data-testid={testid}
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          {conceptId && (
            <ConceptNode
              size={24}
              mastery={after}
              tier={tierFor(after)}
              courseColor="var(--sap-500)"
              nodeId={conceptId}
            />
          )}
          <span className="truncate text-lg font-semibold">{name}</span>
          <span className="text-base whitespace-nowrap text-text-muted">
            was {Math.round(before * 100)}%
          </span>
          <span className="flex-1" />
          {leveled && (
            <span
              className={cn(
                "inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.5 text-xs tracking-wide text-sap-800 uppercase",
                // It lands after the gain has grown into place.
                "[animation-delay:1400ms]",
                s.sq,
              )}
              data-testid="quiz-v2-leveled"
            >
              Leveled up
            </span>
          )}
        </div>
        <div
          role="img"
          aria-label={`${name}: ${Math.round(before * 100)}% to ${Math.round(after * 100)}%`}
          className="relative h-3.5 overflow-hidden rounded-full bg-bg-soft"
        >
          {/* Runtime: the two segments are the data. */}
          <span
            className="absolute inset-y-0 left-0 bg-accent"
            style={{ width: `${base * 100}%` }}
          />
          <span
            className={cn(
              "absolute inset-y-0 bg-sap-300 transition-[width] delay-500 duration-1200",
              BAR_EASE,
            )}
            style={{ left: `${base * 100}%`, width: settled ? `${gain * 100}%` : "0%" }}
          />
        </div>
      </div>
      <div className="flex flex-col items-end gap-0.5">
        <span className="font-serif text-[32px] leading-none font-semibold tabular-nums">
          {Math.round(after * 100)}%
        </span>
        {delta === 0 ? (
          // Owner decision (takeover §10b): a concept that did not move says
          // so, rather than leaving a gap that reads as a missing number.
          <span
            className="inline-flex items-center rounded-full bg-bg-soft px-2 py-0.5 text-xs font-bold text-text-muted"
            data-testid="quiz-v2-steady"
          >
            Steady
          </span>
        ) : (
          <span
            // Never red: mastery going down is decay or a wrong answer,
            // both ordinary, and alarm styling teaches avoidance.
            className={cn("text-md font-bold", delta > 0 ? "text-positive" : "text-text-muted")}
          >
            {delta > 0 ? `+${delta} pts` : `\u2212${-delta} pts`}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Where the time went, one bar per question, against its recommended time.
 *
 * Not a judgement — a long bar on a hard question is the student thinking,
 * which is the point. It is here because the one thing a summary can tell
 * them that they cannot feel is WHICH question ate the session. A bar over
 * its question's recommended time is coral; the rest are green.
 */
export function TimeChart({
  bars,
  total,
  note,
  settled = true,
}: {
  /** In the order asked. */
  bars: TimeBar[];
  /** The formatted session total. */
  total: string;
  /** The sentence under the chart: how many ran over, and the longest. */
  note?: string;
  settled?: boolean;
}) {
  // The scale leaves 8% above the tallest of the two, so a bar at the top
  // is not flush with the heading.
  const peak = Math.max(1, ...bars.map((bar) => Math.max(bar.ms, bar.aimMs))) * 1.08;
  // Every bar is labelled up to 14; past that, Q1 and every fifth.
  const labelled = (k: number) => bars.length <= 14 || k === 0 || (k + 1) % 5 === 0;
  return (
    <div className="mt-5 flex flex-col gap-2.5" data-testid="quiz-v2-time-chart">
      <div className="flex items-baseline gap-2.5">
        <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
          Time per question
        </span>
        <span className="flex-1" />
        <span className="text-base text-text-dim tabular-nums">
          <strong className="font-bold text-text">{total}</strong>
        </span>
      </div>
      <div className="flex h-19 items-end gap-1.25 border-b border-border-strong">
        {bars.map((bar, k) => {
          const over = isOver(bar);
          const label = `${bar.name}: ${clock(bar.ms)}, recommended ${clock(bar.aimMs)}${over ? ", over" : ""}`;
          return (
            <span
              key={k}
              role="img"
              aria-label={label}
              title={label}
              className="flex h-full min-w-0 flex-1 items-end"
            >
              <span
                className={cn(
                  "block w-full rounded-t-xs transition-[height] duration-900",
                  BAR_EASE,
                  over ? "bg-state-struggle" : "bg-state-mastery",
                )}
                // Runtime: the bar IS the measurement; each starts a beat
                // after the one before it.
                style={{
                  height: settled ? `${(bar.ms / peak) * 100}%` : "0%",
                  transitionDelay: `${500 + k * 30}ms`,
                }}
              />
            </span>
          );
        })}
      </div>
      <div aria-hidden="true" className="-mt-1 flex gap-1.25">
        {bars.map((_, k) => (
          <span
            key={k}
            className="min-w-0 flex-1 text-center text-xs whitespace-nowrap text-text-muted"
          >
            {labelled(k) ? `Q${k + 1}` : ""}
          </span>
        ))}
      </div>
      {note && (
        <span className="text-sm text-text-dim" data-testid="quiz-v2-time-note">
          {note}
        </span>
      )}
    </div>
  );
}

/** The six colours a piece of confetti can be — the greens of the brand,
 *  the XP gold, and one each of the info and struggle tones, so the fall
 *  reads as the session's own palette rather than party supplies. */
const CONFETTI_COLORS = [
  "var(--sap-500)",
  "var(--sap-300)",
  "var(--xp-gold)",
  "var(--info)",
  "var(--state-struggle)",
  "var(--sap-100)",
];

/**
 * The confetti over a finished session.
 *
 * It falls once and is gone, whatever the score: the design celebrates the
 * effort of finishing, and the numbers underneath say how it went. It is a
 * thing that happens on arrival, not a state the screen stays in. It is `aria-hidden` and `pointer-events-none`: it says
 * nothing a screen reader needs and must never be between the student
 * and the two buttons underneath it.
 *
 * The positions are pseudo-random from the index rather than
 * `Math.random()`: the React Compiler's purity rule forbids randomness
 * during render, and a deterministic scatter looks the same to anyone who
 * is not counting.
 */
export function Confetti({ pieces = 70 }: { pieces?: number }) {
  // Skipped, not slowed, under reduced motion: a falling thing that does
  // not fall is just clutter over the numbers.
  const reduced = usePrefersReducedMotion();
  if (reduced) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: pieces }, (_, i) => {
        // A golden-ratio walk: even coverage across the width, no two
        // neighbours in a column, and the same every time.
        const left = ((i * 61.803) % 100).toFixed(1);
        const spin = ((i * 37) % 17) / 17;
        return (
          <span
            key={i}
            className={cn("absolute top-0 rounded-[2px]", s.fall)}
            // Runtime: each piece's own place, size, colour and pace.
            style={{
              left: `${left}%`,
              width: `${6 + ((i * 7) % 6)}px`,
              height: `${10 + ((i * 5) % 8)}px`,
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              animationDuration: `${(2.2 + spin * 1.6).toFixed(2)}s`,
              animationDelay: `${(spin * 0.9).toFixed(2)}s`,
            }}
          />
        );
      })}
    </div>
  );
}
