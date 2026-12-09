"use client";

/**
 * Everything a student can DO to a question, in one row.
 *
 * The row is the Tutor's question foot (`learn/question/QuestionActions`):
 * "How sure?" leads, then a spacer, the help, the ghost opt-out, and the one
 * primary action LAST. It stands in the frame's sticky bar
 * (`SessionLayout`), so the primary is in the same place on every question
 * type however tall the question is.
 *
 * Every control is the house `Button` at its default size, so the row has
 * one height.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { ProgressDots } from "@/components/ui/ProgressDots";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import type { QuizV2Wager } from "@/lib/quizV2/types";

import { Raised, quizStyles as s } from "./kit";
import { WAGERS } from "./SessionChrome";

export interface SessionFooterProps {
  /** The row's left end: "How sure?". */
  leading?: React.ReactNode;
  /** After the spacer, in order: help, the opt-out, the primary last. */
  children?: React.ReactNode;
}

export function SessionFooter({ leading, children }: SessionFooterProps) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-2" data-testid="quiz-v2-footer">
      {leading}
      {/* One group, pushed to the row's end. The buttons used to be loose
          beside a spacer, so on a phone the row broke between them: the
          retry round left Check alone at the start of a second line, and
          the answering row sat left where the verdict's row sits right. */}
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}

/** What the row says once a hint has fixed the wager. */
export const HINTED_NOTE = "Hints used: wager set to Unsure.";

/**
 * How sure are you? (§9.2): required before Check in the main round.
 *
 * The house `SegmentedControl` (the look of the Tutor's own "How sure?"),
 * under a visible label. A radiogroup, so arrow keys move between the
 * options; the 1/2/3 shortcuts are a shortcut, not the only way in.
 *
 * Hints force Unsure (`HINTED_NOTE`): a student who needed help cannot
 * still claim Certain, so the other two stop being choices.
 */
export function HowSure({
  value,
  onChange,
  disabled = false,
  hinted = false,
}: {
  value: QuizV2Wager | null;
  onChange: (wager: QuizV2Wager) => void;
  /** Not a control right now: the answer is being checked. */
  disabled?: boolean;
  hinted?: boolean;
}) {
  const labelId = React.useId();
  return (
    <div className="flex items-center gap-3">
      <span id={labelId} className="text-sm whitespace-nowrap text-text-muted">
        How sure?
      </span>
      <SegmentedControl<QuizV2Wager | "">
        labelledBy={labelId}
        testid="quiz-v2-wager"
        value={value ?? ""}
        onChange={(wager) => {
          if (wager) onChange(wager);
        }}
        options={WAGERS.map((w) => ({
          value: w.value,
          label: w.label,
          disabled: disabled || (hinted && w.value !== "unsure"),
        }))}
      />
    </div>
  );
}

/**
 * Hint, with how many are spent shown as dots (§5.3).
 *
 * Dots rather than "1/3": they say "there are three of these and you have
 * spent one" in a shape, and §5.3's ladder is about spending them
 * deliberately.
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
   *  attempt. Muted ink, never a fade. */
  dim?: boolean;
  className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  return (
    <Raised
      onClick={onUse}
      aria-disabled={disabled}
      className={cn(dim && !disabled && "text-text-muted", className)}
      {...rest}
    >
      <Icon name="art-bulb" size={14} />
      Hint
      <ProgressDots
        orientation="row"
        total={total}
        // No dot is "the current one": a hint is spent or it is not.
        current={-1}
        answered={taken}
        ariaLabel={`${taken} of ${total} hints used`}
      />
    </Raised>
  );
}

/**
 * Check: the row's one primary action.
 *
 * It keeps its width while checking, and swaps its label for a spinner
 * rather than a second line: the row must not reflow at the exact moment
 * the student is waiting to find out whether they were right.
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
      tone="accent"
      fill="solid"
      // NOT `disabled`: a disabled button swallows the click, and the click
      // is the only moment the student is asking what is wrong. An unready
      // Check is the house's unavailable button (`.btn[aria-disabled]`).
      aria-disabled={!ready}
      aria-busy={checking || undefined}
      onClick={onCheck}
      // Its width is held: Check, "Checking…" and the Continue that
      // replaces it must not reflow the row.
      className="min-w-24"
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

/** Skip, the ghost opt-out, with a lock until §5.3 has opened it. */
export function SkipButton({ open, onSkip }: { open: boolean; onSkip: () => void }) {
  return (
    <Button
      variant="ghost"
      // Locked is the house's unavailable button (muted ink, no fade), and
      // still takes the press: the press is what asks why.
      aria-disabled={!open}
      onClick={onSkip}
      data-testid="quiz-v2-skip"
    >
      {!open && <Icon name="lock" size={14} />}
      Skip
    </Button>
  );
}
