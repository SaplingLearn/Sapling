"use client";
// The conversation moving from one session to another (owner, 2026-12-06):
// the old one fades out quickly (`fade`'s exit), then the new one fades and
// rises in (`fadeUp`), one at a time so the chat's layout never holds both.
// A switch is the session on screen becoming another one, or a switch asked
// for in the plan sidebar (`switching`: the screen is empty until the session
// it asked for arrives). A session first coming on screen (a start, a chat's
// opening line) is not a switch and does not animate, and neither does the
// first render. Reduced motion: the conversation swaps at once.
import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";

/** The empty screen of a switch under way, between the old session and the new. */
const SWITCHING = "switching";

export function SessionFade({ sessionId, switching, className, children }: {
  /** The session on screen (live or read-only); null while none is. */
  sessionId: string | null;
  /** A switch the plan sidebar asked for is under way. */
  switching: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const m = useMotionPresets();
  const reduced = useReducedMotion() === true;
  // What the screen last showed, and how many switches it has made.
  const [shown, setShown] = useState({ at: sessionId, turn: 0 });
  const at = sessionId ?? (switching ? SWITCHING : null);
  if (at !== null && at !== shown.at) setShown({ at, turn: shown.at === null ? shown.turn : shown.turn + 1 });
  if (reduced) return <div className={className}>{children}</div>;
  return (
    <AnimatePresence initial={false} mode="wait">
      <motion.div key={shown.turn} className={className} {...m.fadeUp} exit={m.fade.exit}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
