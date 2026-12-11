"use client";
// The Tutor's side columns come and go with motion (owner, 2026-12-01): the
// chat history sidebar and the artifacts window slide open from 0 width and
// slide shut again (lib/motion `collapseX`; reduced motion: a short fade). The
// first render never animates (`initial={false}`), so a page that loads with a
// column open shows it in place.
import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";

/** Keeps a column mounted while it animates out. `children` must carry its own
 *  `collapseX` motion element (the artifacts window does, in RailSlot). */
export function Presence({ show, children }: { show: boolean; children: React.ReactElement }) {
  return <AnimatePresence initial={false}>{show ? children : null}</AnimatePresence>;
}

/** The desktop chat history sidebar, sliding open and shut. Its content keeps
 *  its own width (tutor.module.css `.side`), so it is revealed, never squeezed. */
export function SideSlide({ show, children, testId = "tutor-side-slide" }: { show: boolean; children: React.ReactNode; testId?: string }) {
  const m = useMotionPresets();
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div key="tutor-side" data-testid={testId} className="flex min-h-0 flex-none" {...m.collapseX}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
