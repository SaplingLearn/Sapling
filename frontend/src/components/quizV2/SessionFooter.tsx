"use client";

/**
 * Everything a student can DO to a question, in one fixed band
 * (`Quiz Simulation.dc.html`, the 100px footer).
 *
 * The first build put the wager, Check, Hint and Skip inline under the
 * answer, so they moved with it: a long passage pushed Check off screen,
 * and a short question left it halfway up. The controls now live in a band
 * that never moves, which is what lets a student answer without looking
 * for the button.
 *
 * Three columns, and the middle one is not negotiable: **the wager sits
 * between the help and the commit**, because it is the thing a student is
 * meant to think about in between. Putting it beside Check made it read as
 * part of pressing Check, and §9.2's whole point is that it is a separate
 * judgement (A127's calibration signal).
 *
 * The wager is a SEGMENTED track — three pills in one recessed groove —
 * rather than three separate keys. One of them is always the answer, so
 * they are one control with three positions, not three things to press.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type { QuizV2Wager } from "@/lib/quizV2/types";

import { QuizArt, Raised, quizStyles as s } from "./kit";
import { WAGERS } from "./SessionChrome";

export interface SessionFooterProps {
  /** The left group: help that does not commit the student to anything. */
  left?: React.ReactNode;
  /** The right group: Skip and Check, or Why and Continue. */
  right?: React.ReactNode;
  wager?: React.ReactNode;
}

export function SessionFooter({ left, right, wager }: SessionFooterProps) {
  return (
    <footer
      className={cn(
        "grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-x-column border-t border-border bg-bg px-page-x",
        s.footer,
      )}
      data-testid="quiz-v2-footer"
    >
      <div className="flex items-center gap-3">{left}</div>
      <div>{wager}</div>
      <div className="flex items-center justify-end gap-2.5">{right}</div>
    </footer>
  );
}

/**
 * How sure are you? (§9.2) — required before Check in the main round.
 *
 * A `radiogroup`, so arrow keys move between the options and a screen
 * reader announces "2 of 3"; the 1/2/3 shortcuts are a shortcut, not the
 * only way in. The caption under it is a fixed-height line reading "Set
 * before you check" (§6.4) — the wager is a judgement made BEFORE the
 * answer is committed, and a student who sets it afterwards is reporting
 * how they feel about a result, not how sure they were, which is not the
 * calibration signal A127 is built on.
 *
 * Hints force Unsure (the handoff's "Hints used: wager set to Unsure."): a
 * student who needed help cannot still claim Certain, and the caption says
 * so rather than leaving the track mysteriously stuck.
 */
export function WagerTrack({
  value,
  onChange,
  disabled = false,
  hinted = false,
  hidden = false,
}: {
  value: QuizV2Wager | null;
  onChange: (wager: QuizV2Wager) => void;
  disabled?: boolean;
  hinted?: boolean;
  /** Out of sight and out of reach, but still holding its place: the
   *  footer's two groups must not move when the verdict arrives. */
  hidden?: boolean;
}) {
  // §6.4's caption, and only it. The design also prints a stake per
  // option ("+10 / −5"); those numbers are the old per-answer XP rules and
  // the handoff withholds them until the owner writes mastery-XP copy, so
  // once a wager is set the line goes quiet rather than inventing one.
  const caption = hinted
    ? "Hints used: wager set to Unsure."
    : value === null
      ? "Set before you check"
      : "";
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1.5 transition-opacity",
        hidden && "pointer-events-none opacity-0",
      )}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      <div
        role="radiogroup"
        aria-label="How sure are you?"
        aria-required="true"
        className="inline-flex items-center gap-0.5 rounded-full bg-bg-soft p-1 shadow-[inset_0_2px_3px_rgb(42_39_31_/_0.12)]"
        data-testid="quiz-v2-wager"
      >
        {WAGERS.map((w) => {
          const on = value === w.value;
          return (
            <button
              key={w.value}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={disabled}
              onClick={() => !disabled && onChange(w.value)}
              data-testid={`quiz-v2-wager-${w.value}`}
              className={cn(
                "h-8 rounded-full px-3.5 text-md whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-200",
                on && cn("-translate-y-px bg-brand-forest font-bold text-white [--raise:var(--raise-accent)]", s.raisedCard),
                !on && !disabled && "font-medium text-ink-600 hover:bg-bg-subtle",
                // While the answer is being checked the track is not a
                // control. Muted ink, never a fade (a fade took the labels
                // under AA); the wager already made keeps its fill, because
                // it is still the student's answer to "how sure".
                !on && disabled && "font-medium text-ink-400",
                disabled && "cursor-not-allowed",
              )}
            >
              {w.label}
            </button>
          );
        })}
      </div>
      {/* Fixed height whether or not there is a caption: the track must not
          jump up the footer the first time a student picks one. */}
      <span
        className="h-4 text-sm leading-4 whitespace-nowrap text-text-muted tabular-nums"
        data-testid="quiz-v2-wager-caption"
      >
        {caption}
      </span>
    </div>
  );
}

/**
 * Hint, with how many are left shown as pips (§5.3).
 *
 * The count is a row of three dots rather than "1/3": the pips say "there
 * are three of these and you have spent one" in a shape, which is readable
 * at a glance from across the footer, and §5.3's ladder is about spending
 * them deliberately.
 */
export function HintButton({
  taken,
  total = 3,
  onUse,
  disabled = false,
  dim = disabled,
  className,
  ...rest
}: {
  taken: number;
  total?: number;
  onUse: () => void;
  disabled?: boolean;
  /** Drawn quieter. Its own prop because the key steps back on a first
   *  miss while it still works there: pressing it starts the second
   *  attempt (`useHint`, :1163). Muted ink, never a fade; a key that is
   *  `disabled` as well takes the house's disabled look instead. */
  dim?: boolean;
  className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  return (
    <Raised
      size="lg"
      onClick={onUse}
      aria-disabled={disabled}
      className={cn("min-w-26", dim && !disabled && "text-text-muted", className)}
      {...rest}
    >
      {/* §4.4's own artwork at its own tone, which is what the key is
          drawn with. `Icon`'s `art-bulb` is a single-stroke outline in
          inherited ink -- a different drawing and no colour. */}
      <QuizArt name="bulb" size={16} className={disabled ? undefined : "text-info"} />
      Hint
      <span aria-hidden="true" className="mr-1 ml-1.5 h-5 w-px bg-border" />
      <span
        role="img"
        aria-label={`${taken} of ${total} hints used`}
        className="inline-flex gap-1.25"
      >
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cn(
              "size-1.75 rounded-full border transition-colors duration-200",
              i < taken ? "border-warn bg-warn" : "border-border-strong bg-transparent",
            )}
          />
        ))}
      </span>
    </Raised>
  );
}

/**
 * Check — the one loud key on the screen.
 *
 * It keeps its width while checking, and swaps its label for a spinner
 * rather than a second line: the footer must not reflow at the exact
 * moment the student is waiting to find out whether they were right.
 */
export function CheckButton({
  checking = false,
  ready,
  onCheck,
  label = "Check",
}: {
  checking?: boolean;
  ready: boolean;
  onCheck: () => void;
  label?: string;
}) {
  return (
    <Raised
      size="lg"
      tone={ready ? "accent" : "neutral"}
      fill="solid"
      // NOT `disabled`: a disabled button swallows the click, and the click
      // is the only moment the student is asking what is wrong.
      aria-disabled={!ready}
      aria-busy={checking || undefined}
      onClick={onCheck}
      className={cn(
        // Its width is held: Check, "Checking…" and the Continue that
        // replaces it must not reflow the footer.
        "min-w-28",
        // An unready Check is the house's unavailable button (`.btn
        // [aria-disabled]`: muted ink on the subtle fill, never a fade),
        // the same look the app's own Submit has before an answer is
        // chosen. The custom property is the 3D key's hook and paints
        // nothing here.
        !ready && "[--raise:var(--quiz-wait-raise)]",
      )}
      data-testid="quiz-v2-check"
    >
      {checking && (
        <span
          aria-hidden="true"
          className={cn(
            // In the label's own ink, so it reads on either fill.
            "size-3.5 rounded-full border-2 border-current/35 border-t-current",
            s.spin,
          )}
        />
      )}
      {checking ? "Checking…" : label}
    </Raised>
  );
}

/** Skip, with the lock that says whether §5.3 has opened it yet. */
export function SkipButton({ open, onSkip }: { open: boolean; onSkip: () => void }) {
  return (
    <Raised
      size="lg"
      aria-disabled={!open}
      onClick={onSkip}
      // Locked is the house's unavailable button (muted ink, no fade).
      className="min-w-26"
      data-testid="quiz-v2-skip"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        // The open shackle is drawn in forest, not ink: the handoff
        // colours the unlocked state as well as reshaping it.
        className={open ? "text-accent" : undefined}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="5" y="11" width="14" height="10" rx="2" />
        {/* The shackle swings open once §5.3 has unlocked it — the state is
            a shape, not only a colour. */}
        <path d={open ? "M8 11V7a4 4 0 0 1 7.5-2" : "M8 11V8a4 4 0 0 1 8 0v3"} />
      </svg>
      Skip
    </Raised>
  );
}
