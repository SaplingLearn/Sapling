"use client";
/**
 * The workspace's own keys. Alt, because browsers keep Ctrl+T, Ctrl+W and
 * Ctrl+Tab for themselves. Read by position (`code`): with Alt held, a Mac
 * types a symbol in place of the letter.
 */
import React from "react";

import { useLatest } from "@/lib/notes/useLatest";

export interface WorkspaceKeys {
  /** The tab at `index`; 0 is the Library. */
  goAt: (index: number) => void;
  search: () => void;
  closeFront: () => void;
}

export function useWorkspaceKeys(keys: WorkspaceKeys): void {
  const latest = useLatest(keys);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+Alt is AltGr, which types characters on many keyboards.
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      const run = digit
        ? () => latest.current.goAt(Number(digit[1]) - 1)
        : { KeyT: latest.current.search, KeyW: latest.current.closeFront }[e.code];
      if (!run) return;
      e.preventDefault();
      e.stopPropagation();
      run();
    };
    // Before the editor, which would take the key as something typed.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [latest]);
}
