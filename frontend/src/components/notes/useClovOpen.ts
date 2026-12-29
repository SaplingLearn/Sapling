"use client";
/**
 * Whether Ask Clov is open, remembered in this browser. Beside notes it starts
 * open; beside an original it starts as its button, and is remembered apart.
 * With two windows side by side it covers its own, so there it always starts
 * closed and nothing is remembered.
 */
import React from "react";

import { usePane } from "../workspace/WorkspaceContext";

const KEYS = { notes: "sapling:clovClosed", original: "sapling:clovClosedOriginal" };

export function useClovOpen(beside: keyof typeof KEYS) {
  const key = KEYS[beside];
  const { active, half } = usePane();
  const [open, setOpen] = React.useState(beside === "notes");

  React.useEffect(() => {
    if (half) setOpen(false);
  }, [half]);
  React.useEffect(() => {
    // Again on each return to this tab: another may have opened or closed it.
    if (!active || half) return;
    try {
      const closed = localStorage.getItem(key);
      setOpen(beside === "notes" ? closed !== "1" : closed === "0");
    } catch { /* private mode */ }
  }, [active, half, beside, key]);

  const toggle = React.useCallback(() => {
    setOpen(was => {
      try { if (!half) localStorage.setItem(key, was ? "1" : "0"); } catch { /* private mode */ }
      return !was;
    });
  }, [key, half]);

  return { open, setOpen, toggle };
}
