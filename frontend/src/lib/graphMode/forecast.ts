/**
 * How much of a concept a student will still recall D days from now if they
 * study nothing: a power-law forgetting curve (the shape FSRS uses) whose
 * stability grows with mastery and with practice.
 *
 * This is a client-side ESTIMATE from two numbers every graph node already
 * carries (mastery, last studied). The handoff (docs/design/graph-mode.md,
 * "Forecast") moves it server-side once review history is exposed; until
 * then the copy says "about" and "slips", never a precise recall figure.
 */
import { tierFor } from "@/lib/graph/nodeStyle";
import type { Concept } from "./model";

/** Below this mastery a concept is not tracked for fading: there is little to lose. */
const TRACK_MIN = 0.2;
/** A drop this large is worth a review even inside one tier. */
const NOTABLE_DROP = 0.1;

/** Projected mastery `days` from now; `practice` is how many times it was studied. */
export function project(c: Pick<Concept, "p" | "ago">, days: number, practice = 0): number {
  if (c.ago == null || c.p <= 0 || days <= 0) return c.p;
  const stability = 1 + 30 * c.p ** 2.5 + practice * 0.6;
  const recall = (t: number) => (1 + t / (9 * stability)) ** -1.4;
  return (c.p * recall(c.ago + days)) / recall(c.ago);
}

/** Worth refreshing before then: it drops a tier, or loses 10+ points. */
export function atRisk(c: Pick<Concept, "p" | "ago">, days: number, practice = 0): boolean {
  if (c.p < TRACK_MIN || days <= 0) return false;
  const q = project(c, days, practice);
  return tierFor(q) !== tierFor(c.p) || c.p - q >= NOTABLE_DROP;
}

/** Fading now: studied before, and a week of nothing would cost it 10+ points or a tier. */
export function isFading(c: Pick<Concept, "p" | "ago">, practice = 0): boolean {
  return c.ago != null && c.ago >= 3 && atRisk(c, 7, practice);
}
