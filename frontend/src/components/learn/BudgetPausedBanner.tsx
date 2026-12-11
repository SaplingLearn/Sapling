"use client";
// Learning loop (PKG-13): the budget pause banner (spec §3.5 hard level, §13
// A20/A26/A39). Shared by LoopLearn (`loop-budget-paused`) and DueQueue
// (`review-budget-paused`). A status line, never a toast: the pause is a
// state of the student's day, not an error, and nothing on a client timer
// clears it — the next successful tutor turn or a reload does.
import React from "react";
import { motion } from "framer-motion";

import type { LoopBudgetPause } from "@/lib/api";
import { useMotionPresets } from "@/lib/motion";
import { aiLimitReachedMessage, formatResetAt } from "@/lib/resetTime";
import { Icon } from "../Icon";

// The reset time moved to lib/resetTime (Settings → AI plan says it too); the
// learn/ callers keep importing it from here.
export { formatResetAt };

// A status line on the warn tint; the bell sits on the first line of text.
const BANNER = "flex items-start gap-2.5 rounded-md bg-warn-soft px-3.5 py-2.5 text-md leading-[1.45] text-text";

export function BudgetPausedBanner({
  testId,
  resetAt,
  sessionCapped = false,
  message,
  children,
}: {
  testId: string;
  resetAt: string | null;
  sessionCapped?: boolean;
  message: React.ReactNode;
  children?: React.ReactNode;
}) {
  // The pause rises into place when it starts (`fadeUp`).
  const m = useMotionPresets();
  return (
    <motion.div
      {...m.fadeUp}
      role="status"
      data-testid={testId}
      data-reset-at={resetAt ?? ""}
      data-session-capped={sessionCapped ? "true" : "false"}
      className={BANNER}
    >
      <span aria-hidden className="inline-flex pt-0.5 text-warn">
        <Icon name="bell" size={14} />
      </span>
      <div className="min-w-0 flex-1">
        {message}
        {children}
      </div>
    </motion.div>
  );
}

/** The tutor-pause copy (spec §3.5, §13 A39). `pauseNovice` (#866 K35): the hard
 *  level holds checks on novice-band concepts too (A20), so "practice keeps
 *  working" would promise a "Check me" that cannot pose one. `aiLimit` (#866 K11):
 *  the daily limit on every AI feature pauses checks too, so it never says practice works. */
export function tutorPauseMessage(resetAt: string | null, sessionCapped: boolean, pauseNovice = false, aiLimit = false): string {
  if (aiLimit) return aiLimitReachedMessage(resetAt);
  const when = sessionCapped ? " for this session" : resetAt ? ` until ${formatResetAt(resetAt)}` : " for now";
  const rest = pauseNovice
    ? "Review keeps working, but checks on concepts you're just starting are paused too."
    : "Practice and review keep working.";
  return `Tutor chat paused${when}. ${rest}`;
}

/** #866 K35: "Check me" answered 429 — at the hard level the concept's check is
 *  held (a novice-band concept, A20): say so beside the button. */
export function checkPausedNote(pause: LoopBudgetPause): string {
  const until = pause.sessionCapped ? " for this session" : pause.resetAt ? ` until ${formatResetAt(pause.resetAt)}` : " for now";
  return `Checks on this concept wait${until}: you're just starting it, and AI features are paused. Keep going with review on Study.`;
}
