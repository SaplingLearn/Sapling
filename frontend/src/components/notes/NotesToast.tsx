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

export function NotesToast({ message }: { message: string }) {
  return (
    <div role="status" data-testid="notes-toast" className="absolute left-1/2 bottom-8 [transform:translateX(-50%)] z-30 py-3 px-4.5 rounded-[12px] bg-ink-800 text-sidenav-fg text-[15px] font-semibold [box-shadow:0_10px_28px_rgba(25,37,11,0.25)]">{message}</div>
  );
}

/** One message at a time, cleared on its own. */
export function useNotesToast(): {
  message: string | null;
  flash: (message: string) => void;
} {
  const [message, setMessage] = React.useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const flash = React.useCallback((next: string) => {
    if (timer.current) clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(null), TOAST_MS);
  }, []);

  return { message, flash };
}
