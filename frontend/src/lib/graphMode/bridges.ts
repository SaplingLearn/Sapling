/**
 * Bridges: the same idea in two of the student's courses, where they are
 * strong on one side and weak on the other, so the strong side can teach the
 * weak one.
 *
 * Phase 1 finds them the only way the graph payload allows: two concepts in
 * different courses whose names match once case, punctuation and a trailing
 * plural are ignored. That misses "Binary" ↔ "Bitwise Operations"; the
 * stored cross-course links (and their one-line "why") come from the
 * backend (docs/design/graph-mode-spec.html, 8.5).
 */
import { pct, type Concept, type GraphModel } from "./model";

export type Bridge = {
  strong: Concept;
  weak: Concept;
  /** Mastery gap, strong minus weak. */
  gap: number;
  /** Why they are the same idea; null until stored bridges carry one. */
  why: string | null;
};

/** Below this gap the strong side has little to teach. */
const MIN_GAP = 0.25;

export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

export function findBridges(m: GraphModel): Bridge[] {
  const byName = new Map<string, Concept[]>();
  for (const c of m.concepts.values()) {
    const k = normaliseName(c.name);
    if (!k) continue;
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const out: Bridge[] = [];
  for (const group of byName.values()) {
    if (new Set(group.map((c) => c.courseId)).size < 2) continue;
    const sorted = [...group].sort((a, b) => b.p - a.p);
    const strong = sorted[0];
    for (const weak of sorted.slice(1)) {
      if (weak.courseId === strong.courseId || strong.p - weak.p < MIN_GAP) continue;
      out.push({ strong, weak, gap: strong.p - weak.p, why: null });
    }
  }
  return out.sort((a, b) => b.gap - a.gap || (a.weak.id < b.weak.id ? -1 : 1));
}

export function bridgeSentence(b: Bridge, courseName: (id: string) => string): string {
  const side = (c: Concept) => `${c.name} (${courseName(c.courseId)}, ${pct(c.p)}%)`;
  return `${side(b.strong)} and ${side(b.weak)} are the same idea.${b.why ? ` ${b.why}` : ""} Starting from what you know makes it quicker to learn.`;
}
