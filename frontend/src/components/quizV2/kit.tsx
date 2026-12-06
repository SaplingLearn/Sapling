"use client";

/**
 * Quiz v2's shared surfaces (`Quiz Simulation.dc.html`).
 *
 * The simulation is built from four shapes, repeated everywhere: a RAISED
 * button, a PILL chip, an OPTION row, and a verdict BADGE. Building each
 * screen's own version of them is what made the first pass read as a
 * wireframe — the same control looked different on three screens and like
 * the design on none.
 *
 * The raise is the whole signature: a solid offset shadow, no blur, and
 * pressing moves the surface down onto it. It lives in `quizV2.module.css`
 * because it needs `:active`, which a utility cannot express; everything
 * else here is tokens.
 *
 * Icons come from the app's own set (`components/Icon`). The handoff ships
 * its artwork recoloured into twelve folders, but it is the same artwork
 * the repo already has, and `Icon` paints with `currentColor` — so the
 * colour is a token here rather than a second copy of the file.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

import s from "./quizV2.module.css";

export type Tone = "neutral" | "accent" | "info" | "warn" | "err" | "ok";

/** The raise colour per tone: a darker sibling of the surface above it. */
const RAISE: Record<Tone, string> = {
  neutral: "[--raise:var(--raise-neutral)]",
  accent: "[--raise:var(--raise-accent)]",
  info: "[--raise:var(--raise-info)]",
  warn: "[--raise:var(--raise-warn)]",
  err: "[--raise:var(--raise-err)]",
  ok: "[--raise:var(--raise-ok)]",
};

const SOLID: Record<Tone, string> = {
  neutral: "bg-bg-panel text-text border-border",
  accent: "bg-accent text-accent-fg border-accent",
  info: "bg-info text-bg border-info",
  warn: "bg-warn text-bg border-warn",
  err: "bg-err text-bg border-err",
  ok: "bg-state-mastery text-bg border-state-mastery",
};

const SOFT: Record<Tone, string> = {
  neutral: "bg-bg-panel text-text border-border",
  accent: "bg-sap-100 text-accent border-accent",
  info: "bg-info-soft text-info border-info",
  warn: "bg-warn-soft text-warn border-warn",
  err: "bg-err-soft text-err border-err",
  ok: "bg-sap-100 text-sap-800 border-state-mastery",
};

export interface RaisedProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  /** `solid` fills with the tone; `soft` tints it; `plain` is the panel. */
  fill?: "solid" | "soft" | "plain";
  /** The chosen state: lifts OFF the page, so "selected" and "being
   *  pressed" never look like the same thing. */
  chosen?: boolean;
  size?: "sm" | "md" | "lg";
}

const SIZE = {
  sm: "h-9 px-3.5 text-md",
  md: "h-11 px-5 text-base",
  lg: "h-14 px-5.5 text-[15px]",
};

/** The simulation's button: raised, and pressed down onto its own shadow.
 *
 *  Forwards its ref: a dialog has to be able to open focus on a specific
 *  key, and the safe one is usually not the first in the DOM. */
export const Raised = React.forwardRef<HTMLButtonElement, RaisedProps>(function Raised(
  {
    tone = "neutral",
    fill = "plain",
    chosen = false,
    size = "md",
    className,
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-quiz border font-bold whitespace-nowrap",
        "disabled:cursor-not-allowed disabled:opacity-60",
        SIZE[size],
        fill === "solid" ? SOLID[tone] : fill === "soft" ? SOFT[tone] : SOLID.neutral,
        RAISE[tone],
        s.raised,
        chosen && s.lifted,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

export interface PillProps {
  tone?: Tone;
  /** A coloured dot before the label — the concept chip's mastery colour. */
  dot?: string;
  icon?: string;
  children: React.ReactNode;
  className?: string;
  testid?: string;
  title?: string;
}

/** The simulation's chip: a 36px pill with a 1.5px border. Used for the
 *  concept, the source, "Skipped earlier", "Retry round" and the wager. */
export function Pill({ tone = "neutral", dot, icon, children, className, testid, title }: PillProps) {
  return (
    <span
      title={title}
      data-testid={testid}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-full border-[1.5px] px-[11px] text-base font-bold whitespace-nowrap",
        SOFT[tone],
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="size-3 shrink-0 rounded-full"
          // Runtime: the concept's own mastery colour.
          style={{ background: dot }}
        />
      )}
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

export type Verdict = "correct" | "wrong" | "partial";

/**
 * The round badge that lands on a marked answer.
 *
 * Partial is a HALF-FILLED circle rather than a third colour: it says "some
 * of this" in a shape, which survives being read quickly and being read by
 * someone who cannot separate the green from the red.
 */
export function VerdictBadge({
  verdict,
  size = 24,
  className,
}: {
  verdict: Verdict;
  size?: number;
  className?: string;
}) {
  const label = verdict === "correct" ? "Correct" : verdict === "wrong" ? "Incorrect" : "Partly";
  if (verdict === "partial") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        role="img"
        aria-label={label}
        className={cn("shrink-0", s.sq, className)}
      >
        <circle cx="12" cy="12" r="10" fill="none" stroke="var(--warn)" strokeWidth="2" />
        <path d="M12 2a10 10 0 0 0 0 20z" fill="var(--warn)" />
      </svg>
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "grid shrink-0 place-items-center rounded-full text-bg",
        verdict === "correct" ? "bg-state-mastery" : "bg-err",
        s.sq,
        className,
      )}
      // Runtime: the caller's size.
      style={{ width: size, height: size }}
    >
      <Icon name={verdict === "correct" ? "art-check" : "x"} size={Math.round(size * 0.5)} />
    </span>
  );
}

/** The six-dot grab handle on every draggable row. */
export function DragHandle({ className }: { className?: string }) {
  return (
    <svg
      width="8"
      height="14"
      viewBox="0 0 8 14"
      fill="currentColor"
      aria-hidden="true"
      className={cn("shrink-0 text-text-dim", className)}
    >
      {[2, 7, 12].map((cy) => (
        <React.Fragment key={cy}>
          <circle cx="1.5" cy={cy} r="1.5" />
          <circle cx="6.5" cy={cy} r="1.5" />
        </React.Fragment>
      ))}
    </svg>
  );
}

/** The numbered square before an ordered row. */
export function Ordinal({ n }: { n: number }) {
  return (
    <span className="grid size-7.5 shrink-0 place-items-center rounded-sm border border-b-2 border-border bg-bg text-md font-semibold text-text-dim">
      {n}
    </span>
  );
}

export { s as quizStyles };
