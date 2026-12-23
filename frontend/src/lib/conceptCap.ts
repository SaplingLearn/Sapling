// How many concepts a list or map shows before "Show all" (owner, 2026-12-11:
// a course's every concept on one screen was too many). One rule for every
// surface: the surface keeps its own order and the first CONCEPTS_SHOWN of it,
// plus whatever it must never hide (the focused, selected or picked ones),
// and says that more are hidden: components/concepts/ConceptCapNote.tsx.
import { useCallback, useMemo, useState } from "react";

/** The concepts a surface shows before "Show all". */
export const CONCEPTS_SHOWN = 20;

export type Capped<T> = {
  /** What the surface shows, in its own order. */
  shown: T[];
  /** How many it holds in all. */
  total: number;
  /** How many the cap hides (0 when expanded or under it). */
  hidden: number;
};

/** The first `limit` of `items` in their own order, plus every one `keep`
 *  names wherever it sits (still in order); everything when `expanded`. */
export function capConcepts<T>(
  items: readonly T[], idOf: (item: T) => string,
  { expanded = false, limit = CONCEPTS_SHOWN, keep = [] }: { expanded?: boolean; limit?: number; keep?: Iterable<string> } = {},
): Capped<T> {
  const total = items.length;
  if (expanded || total <= limit) return { shown: [...items], total, hidden: 0 };
  const kept = new Set(keep);
  const shown = items.filter((item, i) => i < limit || kept.has(idOf(item)));
  return { shown, total, hidden: total - shown.length };
}

/** The ranking a map uses when it has no order of its own: not yet
 *  Proficient first (the ones worth seeing), each group in the given order.
 *  `ready(item)`: whether the item is Proficient. */
export function leastReadyFirst<T>(items: readonly T[], ready: (item: T) => boolean): T[] {
  return [...items.filter((t) => !ready(t)), ...items.filter((t) => ready(t))];
}

/** `capConcepts` with its own Show all / Show fewer state. Spread `note` into
 *  `ConceptCapNote`. */
export function useConceptCap<T>(
  items: readonly T[], idOf: (item: T) => string, opts: { limit?: number; keep?: readonly string[] } = {},
) {
  const [expanded, setExpanded] = useState(false);
  const { limit, keep } = opts;
  const keepKey = (keep ?? []).join("\u0000");
  const capped = useMemo(
    () => capConcepts(items, idOf, { expanded, limit, keep: keepKey ? keepKey.split("\u0000") : [] }),
    // idOf is read, never stored: a new arrow each render must not recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, expanded, limit, keepKey],
  );
  const toggle = useCallback(() => setExpanded((e) => !e), []);
  const capable = items.length > (limit ?? CONCEPTS_SHOWN);
  return { ...capped, expanded, toggle, note: { total: capped.total, shown: capped.shown.length, expanded, capable, onToggle: toggle } };
}
