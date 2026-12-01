"use client";
// Moving through the artifacts pane: opening an artifact (or Make something)
// slides its view in from the right, and going back slides the list in from
// the left, so the pane reads as going one level in and back out. The first
// view never animates; reduced motion is a short fade (MotionProvider's
// reducedMotion="user" drops the slide). No exit: the old view never lingers
// beside the new one.
import React, { useState } from "react";
import { motion } from "framer-motion";
import { MOTION } from "@/lib/designTokens";
import { useMotionPresets } from "@/lib/motion";

export function PaneSwap({ openId, className, children }: {
  /** What the pane shows: null is the list, anything else one artifact or a setup. */
  openId: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const m = useMotionPresets();
  // Animate every change after the first view (including back to it).
  const [shown, setShown] = useState(openId);
  const [moved, setMoved] = useState(false);
  if (shown !== openId) {
    setShown(openId);
    setMoved(true);
  }
  const key = openId ?? "";
  const from = openId === null ? -MOTION.offset.slide : MOTION.offset.slide;
  return (
    <motion.div key={key} data-testid="artifact-pane-view" className={className}
      initial={moved ? { opacity: 0, x: from } : false}
      animate={{ opacity: 1, x: 0 }} transition={m.transition.base}>
      {children}
    </motion.div>
  );
}
