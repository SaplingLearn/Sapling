"use client";
// The Tutor sidebar and a plan session's own sidebar trade places with motion
// (owner, 2026-12-06): going into a plan session (from the course page, the
// Plans page or a sidebar row) and back out, the outgoing list fades out
// quickly (`fade`'s exit) and the incoming one fades and rises in (`fadeUp`).
// The two are one width (SIDEBAR_W, owner 2026-12-06), so the column and the
// conversation beside it stay still. Reduced motion: the sidebars swap at
// once. The first render never animates.
import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";

/** Which sidebar the column holds. */
export type SidebarPane = "tutor" | "plan";

const PANE = "flex min-h-0 flex-none";

export function SidebarSwitch({ pane, children }: { pane: SidebarPane; children: React.ReactNode }) {
  const m = useMotionPresets();
  const reduced = useReducedMotion() === true;
  return (
    <div data-testid="tutor-side-switch" data-pane={pane} className="relative flex min-h-0 flex-none">
      {reduced ? (
        <div key={pane} data-sidebar-pane={pane} className={PANE}>{children}</div>
      ) : (
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={pane} data-sidebar-pane={pane} className={PANE} {...m.fadeUp} exit={m.fade.exit}>
            {children}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}
