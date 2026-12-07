// What the plan session's sidebar (board 13) draws, kept pure so it tests
// without rendering: the exam's countdown ("in 8 days", by the student's
// local day), each session's concepts with their levels (a concept the graph
// has no name for is left out, never a stand-in), and the line under the
// plan's title (how many concepts are ready, which session is next).
// Levels are the course graph's (lib/levels.ts); an ended plan reads its
// snapshot, as every other plan surface does (usePlans.planConceptLevels).
import { LEVEL_WORDS, type SkillLevel } from "@/lib/levels";
import { planConceptLevels, planDayOf, planReadyCount, type ConceptLevel, type SkillById } from "@/lib/plans/usePlans";
import type { Plan, PlanSession } from "@/lib/plans/types";

/** Highest first: the order the dots' words keep. */
const LEVEL_ORDER: readonly SkillLevel[] = ["profic", "develop", "novice", "not_started"];

const DAY_MS = 86_400_000;

/** Whole local days from `today` to an ISO day (negative once it has passed); null when unreadable. */
export function daysTo(iso: string, today: Date): number | null {
  const day = planDayOf(iso);
  if (!day) return null;
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((day.getTime() - now.getTime()) / DAY_MS);
}

/** The exam's countdown: "today", "tomorrow", "in 8 days"; once past, "yesterday", "3 days ago". */
export function countdownWords(iso: string, today: Date): string | null {
  const n = daysTo(iso, today);
  if (n === null) return null;
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 1 ? `in ${n} days` : `${-n} days ago`;
}

/** The dated item that closes the timeline (an exam or an assignment), or null. */
export function milestoneOf(plan: Pick<Plan, "target">): { kind: "exam" | "assignment"; title: string; date: string } | null {
  const { kind, date, title } = plan.target;
  if ((kind !== "exam" && kind !== "assignment") || !date || !planDayOf(date)) return null;
  return { kind, title, date };
}

/** A session's concepts with their names and levels, in order; a nameless one is left out. */
export function sessionConcepts(
  session: Pick<PlanSession, "concept_ids">, plan: Pick<Plan, "readiness_end">, skillById: SkillById, nameOf: (id: string) => string,
): ConceptLevel[] {
  return planConceptLevels(session.concept_ids, plan, skillById, nameOf).filter((c) => c.name);
}

/** "2 Proficient, 1 Not started": each level present, highest first. */
export function levelsLabel(levels: readonly SkillLevel[]): string {
  return LEVEL_ORDER.map((l) => [l, levels.filter((x) => x === l).length] as const)
    .filter(([, n]) => n > 0).map(([l, n]) => `${n} ${LEVEL_WORDS[l]}`).join(", ");
}

/** "1 concept", "6 concepts". */
export const conceptCount = (n: number) => `${n} concept${n === 1 ? "" : "s"}`;

/** Where the plan stands, for the line under its title. */
export type PlanReadiness = {
  /** Every concept in the plan (the course page and the plans page count the same). */
  total: number;
  /** Proficient ones: usePlans.planReadyCount's number. */
  ready: number;
  sessions: number;
  /** The plan's next session's number; null with none left. */
  next: number | null;
};

/** Where the plan stands: its ready concepts, and its next session. */
export function planReadiness(plan: Pick<Plan, "concept_ids" | "readiness_end" | "sessions">, skillById: SkillById): PlanReadiness {
  const next = plan.sessions.find((s) => s.state === "next") ?? plan.sessions.find((s) => s.state !== "done");
  return { total: plan.concept_ids.length, ready: planReadyCount(plan, skillById), sessions: plan.sessions.length, next: next?.index ?? null };
}

/** The line's sessions word: "Session 2 of 4" (the plan's next); "All 4 sessions done". Which are done the timeline shows. */
export function sessionsLine(r: Pick<PlanReadiness, "sessions" | "next">): string {
  if (r.next === null) return r.sessions === 1 ? "The session is done" : `All ${r.sessions} sessions done`;
  return `Session ${r.next} of ${r.sessions}`;
}
