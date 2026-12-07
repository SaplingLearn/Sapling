"use client";
import React from "react";
import { cn } from "@/lib/cn";
import { SquirrelMascot, squirrelWidth } from "../mascot/SquirrelMascot";

// Pre-revamp typing animation (main@929658f:app/dashboard/page.tsx:257-284):
//  - Types one char every 55ms.
//  - Thin forest-green vertical bar '|' cursor, weight 200, blinks 530ms.
//  - When the text finishes typing, wait 300ms then hide the cursor
//    entirely (no perpetual blinking).
//  - Exposes an onDone callback so the parent can fade the quote in once
//    the greeting settles.
function Typewriter({
  text,
  speed = 55,
  onDone,
}: {
  text: string;
  speed?: number;
  onDone?: () => void;
}) {
  const [shown, setShown] = React.useState("");
  const [done, setDone] = React.useState(false);
  const [cursorOn, setCursorOn] = React.useState(true);

  // Keep onDone in a ref so the typing effect only restarts when text
  // or speed changes — not on every parent re-render.
  const onDoneRef = React.useRef(onDone);
  React.useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  React.useEffect(() => {
    setShown("");
    setDone(false);
    setCursorOn(true);
    let i = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const iv = setInterval(() => {
      i += 1;
      setShown(text.slice(0, i));
      if (i >= text.length) {
        clearInterval(iv);
        settleTimer = setTimeout(() => {
          setDone(true);
          onDoneRef.current?.();
        }, 300);
      }
    }, speed);
    return () => {
      clearInterval(iv);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [text, speed]);

  React.useEffect(() => {
    if (done) { setCursorOn(false); return; }
    const blink = setInterval(() => setCursorOn((v) => !v), 530);
    return () => clearInterval(blink);
  }, [done]);

  return (
    <span>
      {shown}
      <span
        aria-hidden
        className="ml-px text-accent font-extralight [transition:opacity_0.1s]" style={{ opacity: done ? 0 : cursorOn ? 1 : 0 }}
      >
        |
      </span>
    </span>
  );
}

/** The squirrel's height beside the greeting. On desktop it stands 24px
 *  taller than the text (the greeting's 48px line, 8px, the quote's 22px
 *  line: 78px) and overhangs it 12px above and below (-my-3), so the row is
 *  still the text's height and the lines stay where DashboardStage's frosted
 *  ovals expect them. On a phone it is a little shorter than the text. */
export const HERO_SQUIRREL_HEIGHT = { desktop: 102, mobile: 72 } as const;

/** How far right the greeting's text starts: the waving squirrel's width
 *  plus the 16px gap (109px). DashboardStage's hero slot is that much wider
 *  than it was (max-w-178, from max-w-150) so the greeting keeps its room. */
export const HERO_TEXT_INSET = squirrelWidth("wave", HERO_SQUIRREL_HEIGHT.desktop) + 16;

/**
 * The dashboard's greeting: the waving squirrel, then "<time of day>,
 * <first name>" typed out and the quote that fades in under it. A plain
 * render call, not a component (see Dashboard: the element tree must stay
 * the same across a layout flip so the typing greeting is never remounted).
 */
export function renderHeroBlock({
  centered, isMobile, greetingText, greetingDone, onGreetingDone, quote,
}: {
  /** Legacy (top-nav) desktop centres the hero. */
  centered: boolean;
  isMobile: boolean;
  greetingText: string;
  greetingDone: boolean;
  onGreetingDone: () => void;
  quote: string;
}) {
  return (
    <div
      data-testid="dashboard-hero"
      className={cn("flex items-center gap-4", centered ? "justify-center text-center" : "text-left", isMobile ? "py-3.5 px-1 gap-3" : "pt-1.5 px-0 pb-4.5")}
    >
      <SquirrelMascot
        pose="wave"
        height={isMobile ? HERO_SQUIRREL_HEIGHT.mobile : HERO_SQUIRREL_HEIGHT.desktop}
        className={isMobile ? undefined : "-my-3"}
      />
      <div className="min-w-0">
        <h1
          className={cn("h-serif", "m-0 font-semibold text-text tracking-[-0.02em] leading-[1.15]", isMobile ? "text-[34px]" : "text-[42px]")}
        >
          <Typewriter text={greetingText} onDone={onGreetingDone} />
        </h1>
        {quote && (
          <p
            aria-hidden={!greetingDone}
            className={cn("body-serif", "max-w-160 text-base italic text-text-dim leading-[1.55] [transition:opacity_0.55s_var(--ease)_0.15s,_transform_0.55s_var(--ease)_0.15s]", "mt-2 mx-0 mb-0", greetingDone ? "opacity-100" : "opacity-0", greetingDone ? "[transform:translateY(0)]" : "[transform:translateY(-6px)]")}
          >
            {`"${quote}"`}
          </p>
        )}
      </div>
    </div>
  );
}
