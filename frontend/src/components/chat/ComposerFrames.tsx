"use client";
// The composer's shape (owner, 2026-12-05: "modernize the feel of this chat"):
// one rounded card floating on the page, its field growing with what is typed,
// and a row inside its foot: the quiet actions on the left, a round send with
// an arrow on the right. ChatPanel's composer and the Tutor's message box
// (home and course page) all draw this one card.
//
// While a written check is open the composer answers it (owner, 2026-12-06:
// "just like inline stuff ... like another normal chat message"): the same
// card, its placeholder asking for the answer, the check's Hint (and a chat's
// Skip) as bare text actions in its foot, and the round send. No frame, label
// or Submit of its own.
import React, { useLayoutEffect } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../Icon";

export type ComposerAnswer = {
  /** "Your answer": the field's accessible name. */
  label: string;
  /** A plan session's check (true) or a chat's quick one (false): a state hook only. */
  graded: boolean;
  /** The check's Hint, a bare text action in the foot. */
  hint?: React.ReactNode;
  /** "Skip" (a chat's quick check), the same. */
  skip?: React.ReactNode;
};

const MOTION = "duration-(--dur-fast) ease-(--ease) motion-reduce:transition-none";

/** The card: a large radius, a 1px border and a soft shadow, on the page. */
export const COMPOSER_CARD = cn(
  "flex flex-col rounded-xl border border-border bg-bg-panel shadow-md transition-[border-color,box-shadow]",
  MOTION,
  "focus-within:border-accent-border focus-within:shadow-lg",
);

/** The card's field: no frame of its own, the body's size, the muted placeholder. */
export const COMPOSER_FIELD = "block w-full resize-none border-0 bg-transparent px-4 pt-3.5 pb-1.5 font-sans text-base leading-normal text-text outline-none placeholder:text-text-muted disabled:cursor-not-allowed";

/** The card's foot: the quiet actions, then the send at the far right. */
const ROW = "flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5";

/** A round control in the card's foot: 32px, the send's size. */
const ROUND = cn("inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 p-0 transition-colors", MOTION);

/** The "+" and its kind: no fill until hovered. */
export const ROUND_QUIET = cn(ROUND, "bg-transparent text-text-muted hover:bg-bg-soft hover:text-text");

/** A bare text action in the card's foot (a check's Hint and Skip): small and
 *  muted, no fill or border, the text darkening on hover. */
export const COMPOSER_TEXT_ACTION = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center rounded-sm border-0 bg-transparent px-2 font-sans text-sm text-text-muted transition-colors",
  MOTION,
  "hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
  "disabled:cursor-default disabled:hover:text-text-muted aria-disabled:cursor-default aria-disabled:hover:text-text-muted",
);

/** Send's two looks: the accent when there is something to send, muted when not (or busy). */
export function roundSendClass(ready: boolean): string {
  return cn(ROUND, ready ? "bg-accent text-accent-fg hover:brightness-110" : "cursor-default bg-bg-soft text-text-muted");
}

/** How many lines the field grows to before it scrolls inside. */
export const COMPOSER_MAX_ROWS = 8;

/**
 * Fit a textarea to what is typed in it: its own rows at the least (the
 * `rows` attribute), `maxRows` lines at the most, then it scrolls inside.
 * Without layout (jsdom, a hidden field) the height is left to CSS.
 */
export function growField(el: HTMLTextAreaElement, maxRows = COMPOSER_MAX_ROWS): void {
  const cs = getComputedStyle(el);
  const line = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.5;
  const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const cap = line * maxRows + pad;
  el.style.height = "auto";
  const want = el.scrollHeight;
  if (!want) {
    el.style.height = "";
    return;
  }
  el.style.height = `${Math.min(want, cap)}px`;
  el.style.overflowY = want > cap ? "auto" : "hidden";
}

/** Grow the field with its value (see `growField`). */
export function useAutoGrow(ref: React.RefObject<HTMLTextAreaElement | null>, value: string, maxRows = COMPOSER_MAX_ROWS): void {
  useLayoutEffect(() => {
    if (ref.current) growField(ref.current, maxRows);
  }, [ref, value, maxRows]);
}

/** The round send: an arrow up, named "Send". */
export function RoundSend({ ready, testId, onClick, disabled, ariaDisabled }: {
  /** There is text to send and nothing holds it: the accent fill. */
  ready: boolean;
  testId?: string;
  onClick: () => void;
  /** The native disabled state (the composer's). */
  disabled?: boolean;
  /** Disabled for assistive tech only, still focusable (the message box's). */
  ariaDisabled?: boolean;
}) {
  return (
    <button type="button" data-testid={testId} aria-label="Send" title="Send" className={roundSendClass(ready)}
      onClick={onClick} disabled={disabled} aria-disabled={ariaDisabled}>
      <Icon name="arrow-up" size={16} />
    </button>
  );
}

/** Send, turned into Stop while a reply arrives: Send's accent circle with a
 *  solid square in it, 11px, the size modern chats draw it (owner, 2026-12-06:
 *  "the square is too small"). */
export function RoundStop({ onStop }: { onStop: () => void }) {
  return (
    <button data-testid="tutor-stop" type="button" aria-label="Stop response" title="Stop response"
      className={roundSendClass(true)} onClick={onStop}>
      <span aria-hidden data-testid="tutor-stop-square" className="size-2.75 rounded-xs bg-current" />
    </button>
  );
}

/** The card: an optional head, the field, then its foot (`left` … `right`).
 *  `graded` marks the card answering an open check (`loop-answer-box`). */
export function ComposerCard({ head, field, left, right, className, testId, graded }: {
  head?: React.ReactNode;
  field: React.ReactNode;
  left?: React.ReactNode;
  right: React.ReactNode;
  className?: string;
  testId?: string;
  graded?: boolean;
}) {
  return (
    <div data-testid={testId} data-graded={graded === undefined ? undefined : String(graded)}
      className={cn(COMPOSER_CARD, className)}>
      {head}
      {field}
      <div className={ROW}>
        {left}
        <span className="flex-1" />
        {right}
      </div>
    </div>
  );
}
