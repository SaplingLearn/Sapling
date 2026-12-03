"use client";
import React, { useState } from "react";
import { motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";

// The Tutor's motion, one import: the side columns' presence lives in
// Presence.tsx, a start's first frame (the typed line as the conversation's
// first message) in opening.ts, and the page change itself (the message box
// travelling to the composer and back) in pageTransition.ts.
export { Presence, SideSlide } from "./Presence";
export { useOpening } from "./opening";
export { PAGE, pageTransition } from "./pageTransition";

/**
 * Fades its content in when `changeKey` changes: the Tutor's page (home, a
 * course, all sessions, the session), the session's bar with it, and the
 * session's step (Check-in → Plan → Learn → Wrap-up; the phases within one
 * step share it, so the conversation is never remounted between a turn, a
 * check and its feedback). What it first renders is not animated, so the
 * screen's first paint stays still (motion marks a change); every change after
 * that is, a change back to the first key included (the Tutor boots on the
 * session's key and then shows the home: starting a session from the home is
 * a change, and used to cut). A new key remounts the content, as the swap it
 * marks already does; there is no exit, so the old content never lingers
 * beside the new. Where the browser has view transitions, a page change is
 * one (pageTransition.ts): the page left fades out under the travelling box,
 * and this fade is the next page's arrival inside it.
 */
export function ChangeFade({ changeKey, className, children }: { changeKey: string; className?: string; children: React.ReactNode }) {
  const m = useMotionPresets();
  const [firstKey] = useState(changeKey);
  // Once the key has changed, the first one is a page like any other.
  const [changed, setChanged] = useState(false);
  if (!changed && changeKey !== firstKey) setChanged(true);
  return (
    <motion.div key={changeKey} className={className} initial={changed || changeKey !== firstKey ? m.fade.initial : false}
      animate={m.fade.animate} transition={m.fade.transition}>
      {children}
    </motion.div>
  );
}
