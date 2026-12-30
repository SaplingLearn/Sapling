"use client";
/**
 * The Notes page's own toast: the dark centred pill the design draws, not the
 * app's tinted corner toast.
 *
 * The page sits on paper with no chrome of its own, and every message it has
 * is about the document under the cursor ("Link copied", "Replaced the
 * selected text") — so the design puts them where the eye already is. The
 * Library's undo toast is the same pill, for the same reason.
 */
import React from "react";

/** The design's `flash()` holds a message for this long. */
export const TOAST_MS = 2400;

/** One with an Undo stays long enough to read the page and decide. */
export const UNDO_TOAST_MS = 10_000;

export function NotesToast({ message, onUndo }: { message: string; onUndo?: () => void }) {
  return (
    <div role="status" data-testid="notes-toast" className="absolute left-1/2 bottom-8 [transform:translateX(-50%)] z-30 py-3 px-4.5 rounded-md bg-ink-800 text-sidenav-fg text-base font-semibold [box-shadow:var(--shadow-lg)] flex items-center gap-4">
      <span>{message}</span>
      {onUndo && (
        <button
          data-testid="notes-toast-undo"
          onClick={onUndo}
          className="border-0 bg-transparent p-0 text-leaf-100 underline underline-offset-2 [font-family:inherit] text-base font-bold cursor-pointer"
        >Undo</button>
      )}
    </div>
  );
}

/** One message at a time, cleared on its own. */
export function useNotesToast(): {
  message: string | null;
  /** Set when the message on screen can be undone; pressing it clears it. */
  undo: (() => void) | undefined;
  flash: (message: string, undo?: () => void) => void;
} {
  const [shown, setShown] = React.useState<{ message: string; undo?: () => void } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const flash = React.useCallback((message: string, undo?: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    setShown({ message, undo: undo && (() => { setShown(null); undo(); }) });
    timer.current = setTimeout(() => setShown(null), undo ? UNDO_TOAST_MS : TOAST_MS);
  }, []);

  return { message: shown?.message ?? null, undo: shown?.undo, flash };
}
