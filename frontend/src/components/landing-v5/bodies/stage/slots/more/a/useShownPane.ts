'use client';

/**
 * Which pane the index shows: the chosen one, once it has something in it.
 * The first time a tool is chosen its component's chunk may still be on its
 * way; until the pane says it has been drawn (ToolPane's `onReady`), the
 * pane before it stays up, so the frame never shows empty. If the chunk is
 * slow, the chosen pane is shown anyway after HOLD_MS (its frame then holds
 * its place, as every frame on the page does).
 */
import { useEffect, useMemo, useState } from 'react';

export const HOLD_MS = 700;

export function useShownPane(active: number, count: number) {
  const [ready, setReady] = useState<ReadonlySet<number>>(() => new Set());
  const [late, setLate] = useState<number | null>(null);
  const [last, setLast] = useState(active);
  const now = ready.has(active) || late === active;
  // Adjusted while rendering (React's pattern for state derived from a prop).
  if (now && last !== active) setLast(active);

  useEffect(() => {
    if (ready.has(active)) return;
    const t = window.setTimeout(() => setLate(active), HOLD_MS);
    return () => window.clearTimeout(t);
  }, [active, ready]);

  /** One stable callback per pane. */
  const onReady = useMemo(
    () => Array.from({ length: count }, (_, i) => () => setReady((r) => (r.has(i) ? r : new Set(r).add(i)))),
    [count],
  );
  return { shown: now ? active : last, onReady };
}
