"use client";
/**
 * The dashboard's greeting and quote (screens/Dashboard), the greeting
 * typed out letter by letter. Also played by the landing page's recording
 * of the dashboard (landing-v5 reel/DashboardRecording).
 */
import React from "react";
import { cn } from "@/lib/cn";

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
      className={cn(centered ? "text-center" : "text-left", isMobile ? "py-3.5 px-1" : "pt-1.5 px-0 pb-4.5")}
    >
      <h1
        className={cn("h-serif", "m-0 font-semibold text-text tracking-[-0.02em] leading-[1.15]", isMobile ? "text-[34px]" : "text-[42px]")}
      >
        <Typewriter text={greetingText} onDone={onGreetingDone} />
      </h1>
      {quote && (
        <p
          aria-hidden={!greetingDone}
          className={cn("body-serif", "max-w-160 text-base italic text-text-dim leading-[1.55] [transition:opacity_0.55s_var(--ease)_0.15s,_transform_0.55s_var(--ease)_0.15s]", centered ? "mt-2 mx-auto mb-0" : "mt-2 mx-0 mb-0", greetingDone ? "opacity-100" : "opacity-0", greetingDone ? "[transform:translateY(0)]" : "[transform:translateY(-6px)]")}
        >
          &quot;{quote}&quot;
        </p>
      )}
    </div>
  );
}
