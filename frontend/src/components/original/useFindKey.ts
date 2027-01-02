"use client";
import React from "react";

import { usePane } from "@/components/workspace/WorkspaceContext";
import { useLatest } from "@/lib/notes/useLatest";

const WRITING = "[contenteditable='true'], input, textarea";

/**
 * Ctrl+F or Cmd+F, in the tab in front. The browser's own find sees only the
 * pages that are drawn. While something is being written it stays the browser's.
 */
export function useFindKey(onFind: () => void, own: React.RefObject<HTMLElement | null>): void {
  const { workspace, active } = usePane();
  const latest = useLatest(onFind);
  const on = !!workspace && active;
  React.useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
      const at = document.activeElement;
      if (at?.closest(WRITING) && !own.current?.contains(at)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, latest, own]);
}
