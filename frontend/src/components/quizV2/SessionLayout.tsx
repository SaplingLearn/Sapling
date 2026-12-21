"use client";

/**
 * The one frame every quiz session screen is drawn in, and the question
 * screen's own layout inside it.
 *
 * A session is a page of the app like any other: it renders inside the
 * shell's `<main>`, under the house `TopBar`, with the side nav where it
 * always is. Opening, Building, the question, the summary and the error
 * state all share this:
 *
 *   TopBar        "Quiz" over the quiz's title; then any extra controls and,
 *                 last, the one way out. One row, on a phone too: the bar
 *                 is stuck to the top, so a second row is taken from the
 *                 question on every screen
 *   column        800px, centred, `px-8 pt-6 pb-14`, one gap between parts
 *   action bar    (the question screen only) the same width, stuck to the
 *                 bottom of the scrolling `<main>`
 *
 * So nothing jumps between states: the title, the way out and the column's
 * edges are in the same place on all five.
 */

import React from "react";

import { BackLink } from "@/components/BackLink";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/Button";
import { Popover, PopoverAnchor, PopoverTrigger } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";
import { toolArriving, useToolArrival } from "@/lib/toolArrival";

import { quizStyles as s } from "./kit";

/** The frame's column, shared by every state. The summary and the question
 *  card drop into it and bring no page padding of their own. */
export const COLUMN = "mx-auto w-full max-w-280 px-8 max-md:px-5";
/** The column's own stack: its top and bottom inset and the one gap. */
export const COLUMN_STACK = "flex min-w-0 flex-1 flex-col gap-4 pt-6 pb-14";

/**
 * The way out of a session, one control in one place on every state.
 *
 * While a session is live it asks first (`onLeave` opens the Leave dialog);
 * once it is finished or failed there is nothing to keep, and it is a plain
 * link to where the student came from.
 */
export interface QuizExit {
  /** Where it goes, as the button says it ("Study", "Quiz"). */
  label: string;
  href: string;
  /** A live session: ask before leaving, instead of following the link. */
  onLeave?: () => void;
}

export interface QuizFrameProps {
  /** Which of the five states this is (`data-screen`). */
  screen: string;
  /** The quiz's title: what it is about. */
  title: string;
  exit: QuizExit | null;
  /** Extra controls in the bar, before the way out. */
  actions?: React.ReactNode;
  /** The action bar, stuck to the bottom of the page. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function QuizFrame({ screen, title, exit, actions, footer, children }: QuizFrameProps) {
  // Arriving from the Study hub, the frame carries on the arrival its
  // skeleton began (lib/toolArrival.ts); a later frame (the question after the
  // writing screen) is already there and takes nothing.
  const arrival = useToolArrival();
  return (
    <div
      // `overflow-x-clip`: a question slides in from the side, and on a
      // narrow screen that must not give the page a sideways scroll. Clip,
      // not hidden, so the action bar still sticks to the shell's `<main>`.
      className={cn("flex min-h-full flex-col overflow-x-clip bg-bg text-md text-text", arrival.className)}
      style={arrival.style}
      data-testid="quiz-v2-root"
      data-screen={screen}
    >
      <TopBar
        // More air above the title: the quiz's bar is the only thing at the
        // top of a focused screen, and at the house inset it sat squeezed
        // against the window's edge.
        className="pt-9 pb-5 max-md:pt-6"
        title={
          <span
            data-testid="quiz-v2-title"
            title={title}
            // `TopBar` wraps its actions under a title they do not fit
            // beside, and its title cannot shrink. On a phone the bar holds
            // a control after the title (the way out, and on some screens
            // more), so the title is held to what is left of a 390px row
            // and cut with an ellipsis past it.
            className={cn("max-sm:block max-sm:truncate", actions ? "max-sm:max-w-34" : "max-sm:max-w-56")}
          >
            {title}
          </span>
        }
        actions={
          <>
            {actions}
            {exit && <ExitLink exit={exit} />}
          </>
        }
      />
      <div
        // `**:scroll-mb-44`: the action bar is stuck over the bottom of the
        // page, and a browser scrolls a focused control only as far as the
        // edge of the window, which is under the bar. With no margin a
        // keyboard user tabbed onto a control they could not see. 11rem is
        // the bar at its tallest, a verdict on a phone.
        className={cn(COLUMN, COLUMN_STACK, footer && "**:scroll-mb-44")}
        data-testid="quiz-v2-column"
      >
        {children}
      </div>
      {footer && (
        // Stuck to the bottom of the shell's scrolling `<main>`, so the
        // primary action is in the same place on every question however
        // tall the question is. Solid, the page's own ground, with a
        // hairline over it: the question scrolls under, never through.
        // `data-overlay-floor`: a select opened above it opens upward rather
        // than underneath it (CustomSelect's clipBox).
        <div className={cn(COLUMN, "sticky bottom-0 z-5 bg-bg")} data-overlay-floor="" data-testid="quiz-v2-action-bar">
          <div className="flex flex-col gap-3 border-t border-border py-3">{footer}</div>
        </div>
      )}
    </div>
  );
}

/** The house back link (`components/BackLink`), last in the bar. The span
 *  only carries the quiz's own test id; it adds no box of its own. */
function ExitLink({ exit }: { exit: QuizExit }) {
  return (
    <span className="inline-flex shrink-0" data-testid="quiz-v2-leave" data-live={exit.onLeave ? "true" : "false"}>
      {exit.onLeave ? (
        // The link's own accessible name, so the control reads the same in
        // every state.
        <BackLink
          label={exit.label}
          ariaLabel={exit.label === "Back" ? "Back" : `Back to ${exit.label}`}
          onClick={exit.onLeave}
        />
      ) : (
        <BackLink label={exit.label} href={exit.href} />
      )}
    </span>
  );
}

/** A top bar button's size: the back link's own (`BackLink`), so the row
 *  of actions has one height. */
export const BAR_BUTTON = "h-10 shrink-0 gap-1.5 px-3.5 py-0 text-md whitespace-nowrap";

/**
 * The shortcut card's button, and the card hung from it.
 *
 * The card is the CONTENT of a house `Popover` (`panels.ShortcutsPanel`);
 * this holds the popover and its trigger. The trigger reports every press
 * as "the other state", so one handler opens and shuts it; the card turns
 * the popover's own dismissals off, so nothing else reaches it.
 */
export function ShortcutsButton({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  /** The card (`ShortcutsPanel`). */
  children: React.ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={() => onToggle()}>
      {/* The card hangs from this, which is the button's own box, at the
          start of the bottom bar. On a phone the button is gone (there is
          no keyboard), and the anchor keeps no width in the row. */}
      <PopoverAnchor asChild>
        <span className="inline-flex shrink-0">
          <PopoverTrigger asChild>
            <Button
              aria-label="Keyboard shortcuts"
              data-testid="quiz-v2-shortcuts-toggle"
              // Not on a phone: there is no keyboard there, and the bar has
              // one row to give.
              className={cn(
                BAR_BUTTON,
                "w-10 justify-center px-0 text-text-dim max-md:hidden",
                open && "border-accent text-text",
              )}
            >
              {/* The app's icon set has no keyboard. */}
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
        </span>
      </PopoverAnchor>
      {open && children}
    </Popover>
  );
}

export interface SessionLayoutProps extends Omit<QuizFrameProps, "screen" | "footer" | "children"> {
  /** "Question N of M", its bar and the concept chip (`QuizProgress`). */
  progress: React.ReactNode;
  /** Bumped per question: the question replays its slide. */
  slideKey?: string | number;
  /** The question on screen is on its way out (`useSlideOut`): it slides
   *  left and fades before the next one is mounted. */
  leaving?: boolean;
  /** The question card, the hints and what "Why?" opens. */
  children: React.ReactNode;
  /** The verdict on a marked answer (or the reason there is none). It
   *  stands directly above the action row, inside the same sticky bar, so
   *  it is on screen next to Continue however long the question is. */
  banner?: React.ReactNode;
  /** The action row (`SessionFooter`). */
  footer: React.ReactNode;
  /** The drawer, which floats over the page. */
  overlays?: React.ReactNode;
}

/**
 * The question screen: progress, then the question, then the bar.
 *
 * The progress line stays put between questions and only the question
 * slides, so the count ticks over in place while the card changes.
 */
export function SessionLayout({
  progress,
  slideKey,
  leaving = false,
  children,
  banner,
  footer,
  overlays,
  ...frame
}: SessionLayoutProps) {
  // The question the page arrives with from the Study hub comes in with the
  // page (lib/toolArrival.ts), not sideways after it: only the questions
  // after it slide.
  const [arrivedWith] = React.useState(() => (toolArriving() ? slideKey : undefined));
  const slide = !(arrivedWith !== undefined && arrivedWith === slideKey);
  return (
    <>
      <QuizFrame
        screen="session"
        {...frame}
        footer={
          <>
            {/* Always passed, and renders nothing until there is a verdict:
                `empty:hidden` so an empty slot holds no gap. A long
                explanation scrolls inside its own slot rather than taking
                the question's room on a short window. The cap is smaller
                on a phone (192px for 240px), where the bars above and this
                one are stuck over a much shorter page: with it the question
                keeps more than half of an 844px screen however long the
                explanation is. */}
            <div
              className="max-h-60 overflow-y-auto empty:hidden max-md:max-h-48"
              data-testid="quiz-v2-banner-row"
            >
              {banner}
            </div>
            {footer}
          </>
        }
      >
        {/* `my-auto`: centred in the space between the two bars, so a short
            question does not sit at the top with a hole under it. A tall one
            is taller than the space and starts at the top as before. */}
        <div className="my-auto flex flex-col gap-4" data-testid="quiz-v2-session">
          {progress}
          <div
            key={`body:${slideKey}`}
            className={cn("flex flex-col gap-4", slide && s.slideIn, leaving && s.slideOut)}
            data-testid="quiz-v2-body"
          >
            {children}
          </div>
        </div>
      </QuizFrame>
      {overlays}
    </>
  );
}
