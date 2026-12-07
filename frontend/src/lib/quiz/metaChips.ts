/**
 * W7 meta-row chip: Returning.
 *
 * Formula: docs/learning-loop/w7-meta-chips.md. Display only — never mastery.
 */

/** True when the student has studied this concept before. */
export function isReturningConcept(
  timesStudied: number | null | undefined,
  lastStudiedAt: string | null | undefined,
): boolean {
  const times = typeof timesStudied === "number" && Number.isFinite(timesStudied)
    ? Math.max(0, Math.floor(timesStudied))
    : 0;
  if (times >= 1) return true;
  return Boolean(lastStudiedAt && String(lastStudiedAt).trim());
}
