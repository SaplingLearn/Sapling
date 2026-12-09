"use client";

/**
 * Quiz v2's shared surfaces.
 *
 * The button is the app's own (`components/ui/Button`, the `.btn` classes
 * in `styles/components.css`), at the app's own sizes: `Raised` is a thin
 * layer over it that keeps this folder's props and adds the verdict colours
 * the house has no variant for. Chips are `ui/Chip`. The verdict badge, the
 * drag handle and the key cap are the quiz's own and are drawn here.
 *
 * `Raised` is also the seam the PR stacked on this one restyles: it passes
 * the `raised` hook of `quizV2.module.css` through, so the 3D key can be
 * restored there without touching a call site.
 *
 * Icons come from the app's own set (`components/Icon`). The handoff ships
 * its artwork recoloured into twelve folders, but it is the same artwork
 * the repo already has, and `Icon` paints with `currentColor`, so the
 * colour is a token here rather than a second copy of the file.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

import s from "./quizV2.module.css";

export type Tone = "neutral" | "accent" | "info" | "warn" | "err" | "ok";

/**
 * The fills the house button has no variant for: the verdict colours. A
 * marked answer's way forward takes the colour of its banner ("Try again"
 * in the partial amber or the wrong coral), and that meaning is the quiz's
 * own. White on the coral (#b25855, `--state-struggle`) is 4.75:1.
 *
 * Utilities, so they sit over `.btn`.
 */
const VERDICT_FILL: Partial<Record<Tone, string>> = {
  warn: "bg-warn text-white",
  err: "bg-state-struggle text-white",
};

/** The house's unavailable button (`.btn:disabled`), restated as utilities
 *  for a key whose fill is one: muted ink on the subtle fill, never a fade. */
const MUTED =
  "disabled:border-border disabled:bg-bg-subtle disabled:text-ink-400 aria-disabled:border-border aria-disabled:bg-bg-subtle aria-disabled:text-ink-400";

/** The tinted fills of a `soft` key. */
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
  /** `solid` fills with the tone; `soft` tints it; `plain` is the panel.
   *
   *  Onto the house button: `plain` (and a solid `neutral`) is the
   *  secondary; a solid `accent`, `ok` or `info` is the primary, because
   *  the app has one filled button and it is the forest one; a solid
   *  `warn` or `err` keeps its verdict colour. */
  fill?: "solid" | "soft" | "plain";
  /** The chosen state, for the raised style's PR to lift. Flat, it changes
   *  nothing: selection is the border and fill the tone already supplies. */
  chosen?: boolean;
  /** The house button's own sizes (`.btn--sm`, `.btn`, `.btn--lg`). */
  size?: "sm" | "md" | "lg";
}

/** The quiz's button: the house `Button`, with the quiz's tones.
 *
 *  Forwards its ref: a dialog has to be able to open focus on a specific
 *  key, and the safe one is usually not the first in the DOM. */
export const Raised = React.forwardRef<HTMLButtonElement, RaisedProps>(function Raised(
  {
    tone = "neutral",
    fill = "plain",
    // Taken off the DOM props; see `RaisedProps.chosen`.
    chosen: _chosen,
    size = "md",
    className,
    children,
    ...rest
  },
  ref,
) {
  const verdict = fill === "solid" ? VERDICT_FILL[tone] : undefined;
  const primary = fill === "solid" && !verdict && tone !== "neutral";
  return (
    <Button
      ref={ref}
      variant={primary ? "primary" : "secondary"}
      size={size}
      className={cn(
        // `.btn` is left-aligned; a key with a minimum width centres its label.
        "justify-center whitespace-nowrap",
        verdict && cn(verdict, "border-transparent enabled:hover:brightness-105", MUTED),
        fill === "soft" && tone !== "neutral" && cn(SOFT[tone], MUTED),
        s.raised,
        className,
      )}
      {...rest}
    >
      {children}
    </Button>
  );
});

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
        // It paints with the text colour: the amber unless the caller's
        // class says otherwise (a later `text-*` wins the merge).
        className={cn("shrink-0 text-warn", s.sq, className)}
      >
        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 2a10 10 0 0 0 0 20z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "grid shrink-0 place-items-center rounded-full text-bg",
        verdict === "correct" ? "bg-positive" : "bg-state-struggle",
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

/** The house key cap's look (`.answer-option__letter`): a heavier foot. */
const KEYCAP =
  "shrink-0 place-items-center rounded-sm border border-b-2 border-border-strong bg-bg font-sans font-medium text-text-dim";

/** The numbered square before an ordered row. */
export function Ordinal({ n }: { n: number }) {
  return <span className={cn("grid size-7 text-md", KEYCAP)}>{n}</span>;
}

/** A key on the keyboard, named: the shortcut card's "Enter", "H", "Esc". */
export function Keycap({ children }: { children: React.ReactNode }) {
  return (
    // `inline-flex`, never `inline-grid`: the theme's `--spacing-grid` makes
    // that name an `inline-size` too, which pins the cap to the grid gap and
    // lets "1 / 2 / 3" run out of it.
    <kbd className={cn("inline-flex h-6 min-w-7 items-center justify-center px-1.5 text-xs whitespace-nowrap", KEYCAP)}>
      {children}
    </kbd>
  );
}

export { s as quizStyles };
