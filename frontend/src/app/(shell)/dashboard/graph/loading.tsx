"use client";

import { GraphModeSkeleton } from "@/components/graphMode/GraphModeSkeleton";
import { freshHandOff } from "@/lib/graphMode/handoff";
import styles from "./loading.module.css";

// Graph Mode's first paint while its page loads: its own ground, not the
// dashboard's skeleton (the loading.tsx above this one).
//
// Crossing over from the dashboard's button, the morph is on its way and the
// dashboard's own drawing carries the screen: an opaque skeleton here would
// flash between the two, so nothing is drawn. Any other load waits a moment
// before the skeleton fades in, so a fast one never shows it at all.
export default function GraphModeLoading() {
  if (freshHandOff()) return null;
  return (
    <div className={`fixed inset-0 z-50 ${styles.wait}`}>
      <GraphModeSkeleton />
    </div>
  );
}
