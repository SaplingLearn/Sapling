"use client";

import React, { useId } from "react";
import { cn } from "@/lib/cn";

/**
 * One onboarding screen's frame: a centred column that steps in as the screen
 * arrives. `roomy` is a screen with little on it (name, birthday): its heading
 * and content sit together as one group in the middle of the page, instead of
 * the heading at the top and the content adrift below it. `fill` is the legal
 * screens, whose document takes the height left over.
 */
export function Screen({ roomy, fill, children }: {
  roomy?: boolean;
  fill?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col items-center animate-[slide-up_var(--dur-slower)_var(--ease-out)_both]",
        // The line of help stays as close to the heading as on the other screens.
        roomy ? "justify-center gap-7 pb-[4vh] *:data-screen-body:flex-none [&>h1+p]:-mt-4" : "gap-3",
        fill ? "flex-[1_1_0] min-h-0" : "flex-[1_0_auto]",
      )}
    >
      {children}
    </section>
  );
}

/** A screen's content under its heading, centred in the room there is. */
export function ScreenBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div data-screen-body="" className={cn("flex flex-[1_0_auto] flex-col items-center justify-center gap-5.5 w-full", className)}>
      {children}
    </div>
  );
}

/** A panel on a screen: the app's card. */
export const PANEL = "rounded-lg border border-border bg-bg-panel shadow-sm";

/** The label over a group of controls: a heading for that part of the screen. */
export const GROUP_LABEL = "w-full text-left text-base font-semibold text-text [text-shadow:var(--ob-halo)]";

/**
 * A screen's heading, its line of help and any notice about it (a save that
 * sent the student back here). Onboarding moves focus to the heading each
 * time a screen arrives (`data-screen-heading`), and the heading names the
 * notice as its description, so both are read out together.
 */
export function ScreenHead({ title, sub, notice }: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  notice?: React.ReactNode;
}) {
  const noticeId = useId();
  return (
    <>
      <h1
        className="h-serif m-0 w-fit max-w-full shrink-0 rounded-sm px-2 text-center text-balance text-[clamp(var(--fs-3xl),2.4vw,--spacing(9))] text-text [text-shadow:var(--ob-halo)]"
        tabIndex={-1}
        data-screen-heading=""
        aria-describedby={notice ? noticeId : undefined}
      >
        {title}
      </h1>
      {sub && (
        <p className="mx-auto my-0 w-full max-w-130 shrink-0 text-center text-pretty text-base leading-normal text-text-dim [text-shadow:var(--ob-halo)]">
          {sub}
        </p>
      )}
      {notice && (
        <div
          id={noticeId}
          className="mx-auto mt-0.5 w-full max-w-140 shrink-0 rounded-md border border-accent-border bg-accent-soft px-4 py-2.5 text-center text-pretty text-base font-medium text-text"
          data-testid="onboarding-notice"
        >
          {notice}
        </div>
      )}
    </>
  );
}
