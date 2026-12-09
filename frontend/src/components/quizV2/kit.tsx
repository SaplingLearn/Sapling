"use client";

/**
 * Quiz v2's shared surfaces.
 *
 * The quiz is built from four shapes, repeated everywhere: a button, a PILL
 * chip, an OPTION row, and a verdict BADGE. Building each screen's own
 * version of them is what made the first pass read as a wireframe: the same
 * control looked different on three screens.
 *
 * The button is the app's own (`components/ui/Button`, the `.btn` classes
 * in `styles/components.css`): `Raised` is a thin layer over it that keeps
 * this folder's props and adds the verdict colours the house has no
 * variant for. The pill, the badge and the progress bar are the quiz's own
 * and are drawn here.
 *
 * `quizV2.module.css` still carries the `raised` / `lifted` hooks. They are
 * empty in this PR; the handoff's 3D key is restored by refilling them in
 * the PR stacked on this one, so every `Raised` keeps passing them through.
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

import { ART, ART_STROKE, ART_VIEW_BOX, type ArtName } from "./artPaths";
import s from "./quizV2.module.css";

export type Tone = "neutral" | "accent" | "info" | "warn" | "err" | "ok";

/** The edge colour per tone: a darker sibling of the surface above it
 *  (handoff §4.3). Read by `.raised` in quizV2.module.css. */
const RAISE: Record<Tone, string> = {
  neutral: "[--raise:var(--raise-neutral)]",
  accent: "[--raise:var(--raise-accent)]",
  info: "[--raise:var(--raise-info)]",
  // The simulation's `FB.btnShadow`: the two ink tokens.
  warn: "[--raise:var(--warn-ink)]",
  err: "[--raise:var(--err-ink)]",
  ok: "[--raise:var(--raise-ok)]",
};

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

/** The tinted fills: every chip (`Pill`), and a `soft` key. */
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
  /** The chosen state: it rises off the page (`.lifted`), so "selected"
   *  and "being pressed" never look alike. */
  chosen?: boolean;
  size?: "sm" | "md" | "lg";
}

/**
 * The key's height, pinned beside the house size it rides on.
 *
 * `.btn--sm`, `.btn` and `.btn--lg` set the padding and the type; their
 * heights fall out at 28, 36 and 39. The footer and header bands are built
 * around a 40px key (`--quiz-key-h`, `quizV2.module.css`) and the owner
 * approved 32 / 36 / 40 for the quiz on 2026-12-06 (`designContract.test`
 * pins them), so the height is stated and the rest is the house's.
 */
const HEIGHT = {
  sm: "h-8",
  md: "h-9",
  lg: "h-10",
};

/** The quiz's button: the house `Button`, with the quiz's tones.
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
        // The handoff's key (§4.3): a 2px edge on a 12px corner in bold,
        // which is what makes it read as a block standing on its shadow
        // rather than a pill. Over `.btn`, which sets 1px, --r-sm and 500.
        "rounded-quiz-key border-2 font-bold",
        HEIGHT[size],
        verdict && cn(verdict, "border-transparent enabled:hover:brightness-105", MUTED),
        fill === "soft" && tone !== "neutral" && cn(SOFT[tone], MUTED),
        RAISE[fill === "plain" ? "neutral" : tone],
        s.raised,
        chosen && s.lifted,
        className,
      )}
      {...rest}
    >
      {children}
    </Button>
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

/**
 * The chip: a 28px pill with a 1.5px border. Used for the concept, the
 * source, "Skipped earlier", "Retry round" and the wager. It labels the
 * question rather than competing with it, so it sits a step under the
 * smallest key (the simulation draws it at 36; 28 is the brief's §4
 * deviation, and the only one the chip has).
 *
 * Everything else is the simulation's (`Quiz Simulation.dc.html`:218-225):
 * 14px either side, a 7px gap, 14px/600. The concept chip is the one that
 * differs, and `dot` is what makes a chip the concept chip: 15px/700, an
 * 8px gap, a 12px dot, and 11px on the left, because a round dot against a
 * round end reads further in than a letter does. A chip that leads with a
 * glyph of its own takes the same 11 through `className`.
 */
export function Pill({ tone = "neutral", dot, icon, children, className, testid, title }: PillProps) {
  return (
    <span
      title={title}
      data-testid={testid}
      className={cn(
        "inline-flex h-7 items-center gap-1.75 rounded-full border-[1.5px] px-3.5 text-base font-semibold whitespace-nowrap",
        dot && "gap-2 pl-2.75 text-[15px] font-bold",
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
        verdict === "correct" ? "bg-state-mastery" : "bg-state-struggle",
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
    // The house key cap (`.answer-option__letter`): 28px, a heavier foot.
    <span className="grid size-7 shrink-0 place-items-center rounded-sm border border-b-2 border-border-strong bg-bg text-md font-medium text-text-dim">
      {n}
    </span>
  );
}

export { s as quizStyles };

/**
 * One of the handoff's own icons (§4.4).
 *
 * It paints with `currentColor`, and the colour comes from a `text-*`
 * token the caller puts on the element, which is §4.4's instruction
 * verbatim. The design's tone folders are that same choice made by file
 * path: `info/bulb.svg` is #3e6f8a and `text-info` is #3a6984, the AA-safe
 * step under it (A135).
 *
 * Most of the set is solid artwork and is filled. Five icons (`clock`,
 * `lock`, `mic`, `stop`, `target`) are outlines in the source, so they are
 * stroked and left unfilled; filling them would turn a clock into a disc.
 * `artPaths.ts` records which is which.
 *
 * It is deliberately separate from `components/Icon`: that set is
 * single-stroke glyphs sized to sit beside body text, and these are the
 * design's own artwork. Painting one of those in `--warn` would not
 * produce this drawing, which is why the keys looked monochrome.
 *
 * `name` is the generated list of names, so a name the design does not
 * ship is a type error here instead of a blank space on the screen.
 */
export function QuizArt({
  name,
  size = 16,
  className,
}: {
  name: ArtName;
  size?: number;
  className?: string;
}) {
  const art = ART[name];
  if (!art) return null;
  const outline = art.paint === "stroke";
  return (
    <svg
      width={size}
      height={size}
      viewBox={art.viewBox ?? ART_VIEW_BOX}
      fill={outline ? "none" : "currentColor"}
      stroke={outline ? "currentColor" : undefined}
      strokeWidth={outline ? ART_STROKE.width : undefined}
      strokeLinecap={outline ? ART_STROKE.linecap : undefined}
      strokeLinejoin={outline ? ART_STROKE.linejoin : undefined}
      aria-hidden="true"
      className={cn("block shrink-0", className)}
    >
      {art.rects?.map((rect, i) => (
        <rect key={`rect-${i}`} {...rect} />
      ))}
      {art.circles?.map((circle, i) => (
        <circle key={`circle-${i}`} {...circle} />
      ))}
      {art.d.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
