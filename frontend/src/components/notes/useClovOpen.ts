"use client";
/**
 * Whether Ask Clov is open, remembered in this browser: apart for notes and for
 * originals. Beside both it starts as its button (owner, 2026-12-29).
 * With two windows side by side it covers its own, so there it always starts
 * closed and nothing is remembered.
 */
import React from "react";

import { usePane } from "../workspace/WorkspaceContext";

const KEYS = { notes: "sapling:clovClosedNotes", original: "sapling:clovClosedOriginal" };

export function useClovOpen(beside: keyof typeof KEYS) {
  const key = KEYS[beside];
  const { active, half } = usePane();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (half) setOpen(false);
  }, [half]);
  React.useEffect(() => {
    // Again on each return to this tab: another may have opened or closed it.
    if (!active || half) return;
    try {
      setOpen(localStorage.getItem(key) === "0");
    } catch { /* private mode */ }
  }, [active, half, key]);

  const toggle = React.useCallback(() => {
    setOpen(was => {
      try { if (!half) localStorage.setItem(key, was ? "1" : "0"); } catch { /* private mode */ }
      return !was;
    });
  }, [key, half]);

  return { open, setOpen, toggle };
}
