"use client";
// The artifacts window (owner, 2026-12-01): wherever an artifact opens (the
// session, the course page, the home), it opens here. On a computer with the
// side nav that is its own window beside the page (ShellAside, on the nav's
// colour), sliding out of the page's right edge and back; elsewhere it sits
// inside the page. Its width is the student's, one for every window
// (panelWidth.ts `usePanelSize`), changed by dragging the gap before it.
// Keep it inside `Presence` (tutor/Presence.tsx) so it can slide shut.
import React, { useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { ShellAside, useShellAside } from "@/components/ShellAside";
import { PanelResizer } from "../tutor/PanelResizer";
import { usePanelSize } from "../tutor/panelWidth";
import { ArtifactPane, PANE_ID } from "./artifacts/ArtifactPane";

type PaneProps = React.ComponentProps<typeof ArtifactPane>;

export function ArtifactWindow({ onClose, ...pane }: Omit<PaneProps, "wide" | "setWide" | "width" | "detached">) {
  const [wide, setWide] = useState(false);
  const size = usePanelSize();
  const aside = useShellAside();
  const m = useMotionPresets();
  const panelWindow = (
    <motion.div data-testid="tutor-panel-window" {...m.collapseX}
      className={cn("flex min-h-0 min-w-0", wide ? "flex-1" : "flex-none", aside && !wide && "-ml-2" /* the handle sits in the page panel's right margin: an 8px gap */)}>
      {/* The gap before the window: drag it to resize (not while full screen). */}
      {!wide && <PanelResizer width={size.panelWidth} max={size.panelMax} onResize={size.setPanelWidth} onReset={size.resetPanelWidth} controls={PANE_ID} />}
      <ArtifactPane {...pane} wide={wide} setWide={setWide} width={size.panelWidth} detached={!!aside}
        onClose={() => { setWide(false); onClose(); }} />
    </motion.div>
  );
  return aside ? <ShellAside>{panelWindow}</ShellAside> : panelWindow;
}
