"use client";

/**
 * The shape of a quiz v2 question screen (`Quiz Simulation.dc.html`).
 *
 * Three fixed bands over a full-height column:
 *
 * - a **76px header** — leave, the progress pill, the XP
 *   star, the shortcut card's button;
 * - a **52px meta row** — which concept, which source, and the three
 *   things about THIS question a student would otherwise have to
 *   remember: that they skipped it earlier, that this is the retry round,
 *   how long they have been on it;
 * - the **question**, in a 1000px column that scrolls inside itself.
 *
 * The bands are fixed-height and the question scrolls, rather than the
 * page scrolling as a whole, for one reason: the progress bar and the
 * clock must never leave the screen. A student who scrolls to read a long
 * passage should not lose the two things telling them where they are.
 *
 * The meta row and the body slide together between questions, so the
 * concept chip and the question read as one card moving — the chip
 * changing in place while the question slid would look like two unrelated
 * updates.
 */

import React from "react";

import { Button } from "@/components/ui/Button";
import { Popover, PopoverTrigger } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";

import { Pill, quizStyles as s } from "./kit";

export interface SessionLayoutProps {
  /** The header's left slot — the leave ×. */
  onLeave?: () => void;
  /** §9.3: the retry round's way out, "Skip to results". Drawn in the meta
   *  row beside the "Retry round" chip, and only in that round. */
  onSkipToResults?: () => void;
  /** Progress and XP, already assembled by the caller. */
  progress: React.ReactNode;
  xp?: React.ReactNode;
  /** The shortcut card's button and the card itself. The card is the
   *  CONTENT of a house `Popover` (`ShortcutsPanel`); this layout holds the
   *  popover and its trigger, so the card hangs from the button. */
  shortcutsOpen?: boolean;
  onToggleShortcuts?: () => void;
  shortcuts?: React.ReactNode;
  meta: SessionMeta;
  /** Bumped per question: the band and the body replay their slide. */
  slideKey?: string | number;
  /** The question on screen is on its way out (`useSlideOut`): it and its
   *  chip row slide left and fade before the next one is mounted. */
  leaving?: boolean;
  children: React.ReactNode;
  /** The fixed action band. It never moves, which is what lets a student
   *  answer without looking for the button. */
  footer?: React.ReactNode;
  /** Drawers, dialogs and the toast — positioned against this column. */
  overlays?: React.ReactNode;
  /** The verdict on a marked answer: a row of its own between the
   *  question and the footer, outside the scrolling column, so it is on
   *  screen however long the question is (Quiz Simulation.dc.html:613). */
  banner?: React.ReactNode;
}

export interface SessionMeta {
  concept?: string | null;
  /** The concept's mastery colour, as the graph draws it. */
  conceptColor?: string | null;
  /** The source chip, already built (it knows §6.2's three kinds). */
  source?: React.ReactNode;
  /** §9.2: the student skipped this one and it has come back. */
  returning?: boolean;
  /** §9.3: this is the retry round. */
  retry?: boolean;
  /** §9.2: what they wagered, once they have. */
  wager?: string | null;
}

export function SessionLayout({
  onLeave,
  onSkipToResults,
  progress,
  xp,
  shortcutsOpen = false,
  onToggleShortcuts,
  shortcuts,
  meta,
  slideKey,
  leaving = false,
  children,
  footer,
  overlays,
  banner,
}: SessionLayoutProps) {
  return (
    <div className="absolute inset-0 flex flex-col" data-testid="quiz-v2-session">
      <header
        className={cn(
          "relative grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center px-page-x",
          s.header,
        )}
        data-testid="quiz-v2-header"
      >
        {onLeave ? (
          <Button
            variant="ghost"
            onClick={onLeave}
            aria-label="Leave session"
            // The house's quiet icon button, in ink rather than dim.
            className="size-8 justify-center p-0"
            data-testid="quiz-v2-leave"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </Button>
        ) : (
          // An empty cell, not a missing one: the grid's three columns are
          // what keep the progress bar centred whether or not × is there.
          <span aria-hidden="true" className="size-8" />
        )}
        {progress}
        <div className="relative flex items-center gap-4.5">
          {xp}
          {onToggleShortcuts && (
            // The trigger reports every press as "the other state", so one
            // handler opens and shuts it. The card turns the popover's own
            // dismissals off (`ShortcutsPanel`), so nothing else reaches it.
            <Popover open={shortcutsOpen} onOpenChange={() => onToggleShortcuts()}>
              <PopoverTrigger asChild>
                <Button
                  aria-label="Keyboard shortcuts"
                  data-testid="quiz-v2-shortcuts-toggle"
                  className={cn(
                    "order-3 size-7.5 justify-center p-0 text-text-muted",
                    // Open: the edge greens, the glyph does not.
                    shortcutsOpen && "border-brand-forest-bright",
                  )}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="2" y="6" width="20" height="12" rx="2" />
                    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
                  </svg>
                </Button>
              </PopoverTrigger>
              {shortcutsOpen && shortcuts}
            </Popover>
          )}
        </div>
      </header>

      <div className="flex h-11 shrink-0 items-center justify-center">
        <MetaRow
          key={`meta:${slideKey}`}
          meta={meta}
          leaving={leaving}
          onSkipToResults={onSkipToResults}
        />
      </div>

      <div className="flex min-h-0 flex-1 justify-center overflow-y-auto">
        <div
          key={`body:${slideKey}`}
          className={cn(
            "flex flex-col gap-stack pt-2.5 pb-page-y",
            s.column,
            s.slideIn,
            leaving && s.slideOut,
          )}
          data-testid="quiz-v2-column"
        >
          {children}
        </div>
      </div>
      {/* `empty:hidden`: the slot is always passed, and renders nothing
          until there is a verdict; an empty row must not hold 14px. */}
      <div className="flex shrink-0 justify-center px-page-x pb-3.5 empty:hidden" data-testid="quiz-v2-banner-row">
        {banner}
      </div>
      {footer}
      {overlays}
    </div>
  );
}

/**
 * What a student would otherwise have to hold in their head.
 *
 * Each chip answers a question they would ask: what is this about, where
 * did it come from, why am I seeing it again, and how long have I been
 * here. The time sits on the right with the wager, away from the three
 * that describe the question, because it describes the student.
 */
function MetaRow({
  meta,
  leaving,
  onSkipToResults,
}: {
  meta: SessionMeta;
  leaving: boolean;
  onSkipToResults?: () => void;
}) {
  return (
    <div
      className={cn("flex items-center gap-2.5", s.column, s.slideIn, leaving && s.slideOut)}
      data-testid="quiz-v2-meta"
    >
      {meta.concept && (
        <Pill dot={meta.conceptColor ?? "var(--state-neutral)"} testid="quiz-v2-concept">
          {meta.concept}
        </Pill>
      )}
      {meta.source}
      {meta.returning && (
        <Pill tone="info" testid="quiz-v2-returning" className={cn("pl-2.75", s.fade)}>
          <ClockGlyph />
          Skipped earlier
        </Pill>
      )}
      {meta.retry && (
        <Pill tone="warn" testid="quiz-v2-retry-chip">
          Retry round
        </Pill>
      )}
      <span className="flex-1" />
      {meta.retry && onSkipToResults && (
        // The retry round is extra, and nothing introduces it any more: the
        // way past it sits beside the chip that names it. A text button,
        // so it reads as a way out and not as one of the question's keys.
        <Button variant="link" onClick={onSkipToResults} data-testid="quiz-v2-retry-skip">
          Skip to results
        </Button>
      )}
      {meta.wager && (
        <Pill tone="accent" testid="quiz-v2-wager-chip" className={cn("font-bold", s.sq)}>
          {meta.wager}
        </Pill>
      )}
    </div>
  );
}

function ClockGlyph() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
