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

import { ART, ART_STROKE, ART_VIEW_BOX, type ArtName } from "./artPaths";
import s from "./quizV2.module.css";

export type Tone = "neutral" | "accent" | "info" | "warn" | "err" | "ok";

/** The raise colour per tone: a darker sibling of the surface above it. */
const RAISE: Record<Tone, string> = {
  neutral: "[--raise:var(--raise-neutral)]",
  accent: "[--raise:var(--raise-accent)]",
  info: "[--raise:var(--raise-info)]",
  // The simulation's `FB.btnShadow`: #8a3f1e and #8a3f3c, which are the
  // two ink tokens.
  warn: "[--raise:var(--warn-ink)]",
  err: "[--raise:var(--err-ink)]",
  ok: "[--raise:var(--raise-ok)]",
};

const SOLID: Record<Tone, string> = {
  neutral: "bg-bg-panel text-text border-border",
  // The primary green is the brand forest (#445D22), as the simulation
  // fills Check, Continue and Keep going; `--accent` is the highlight role
  // and is a different green (tokens.css says not to merge them). White
  // on it, and on the simulation's wrong-answer coral (#b25855, which is
  // `--state-struggle`; 4.75:1).
  accent: "bg-brand-forest text-white border-brand-forest",
  info: "bg-info text-bg border-info",
  warn: "bg-warn text-white border-warn",
  err: "bg-state-struggle text-white border-state-struggle",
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

/**
 * The key, at Sapling's size rather than the prototype's (owner, 2026-12-06).
 *
 * Every number in this design was measured off the prototype at 1:1, in a
 * 1708x924 frame, and the build matched it. The frame is the problem: the
 * question column is a fixed 1000px, so 1708 is the only width where those
 * numbers are the proportion that was drawn. On a real laptop the same
 * column is 69-78% of the screen, and a 56px key that read as confident at
 * 1708 reads as oversized at 1440 -- with nowhere left for the question.
 *
 * So the quiz is sized against the app it lives in, not the frame it was
 * drawn in. `.btn--lg` (`styles/components.css`) is 39px, `.btn` is 36 and
 * `.btn--sm` is 28; these are those, standing 4px off the page. A student
 * moving from the study guide to a quiz should not feel the controls grow.
 *
 * Scaled flat rather than stepped at a breakpoint: the first attempt at
 * this kept the prototype's numbers and shrank them under `max-[1599px]`,
 * which made the design a different size at three widths and the right one
 * at a width nobody has.
 */
const SIZE = {
  sm: "h-8 px-3 text-sm",
  md: "h-9 px-4 text-md",
  // The handoff's OWN 40px key: `height:40px;padding:0 16px;font-size:14px`
  // ("Quiz Simulation.dc.html"). It draws the footer at 56 and a smaller
  // key at 40, and 40 is also `.btn--lg`'s 39 (`styles/components.css`) --
  // so the size the design already had is the size the app already had.
  lg: "h-10 px-4 text-base",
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
        // `border-2`, which the handoff draws on every one of these
        // (`border:2px solid rgba(42,39,31,0.14)`) and this never had. A
        // 1px hairline under a soft radius is what made a key read as a
        // pill rather than the rectangle that was drawn; the weight of
        // the edge is doing as much of that work as the corner is.
        "inline-flex items-center justify-center gap-2 rounded-quiz-key border-2 font-bold whitespace-nowrap",
        // Muted with colour, never opacity: a fade takes the label below AA.
        "disabled:cursor-not-allowed disabled:border-bg-subtle disabled:bg-bg-subtle disabled:text-ink-400",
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
    <span className="grid size-7.5 shrink-0 place-items-center rounded-sm border border-b-2 border-border bg-bg text-md font-semibold text-text-dim">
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
