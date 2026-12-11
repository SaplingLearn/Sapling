import type { GraphStats } from "@/lib/types";
import type { GraphNode } from "@/lib/data";

/** The dashboard's graph counters (the wire's `total_nodes` is `total`). */
/** A tier's word on the Dashboard: the ladder's on a skill graph (`lib/levels.ts`). */
export { tierWord } from "@/lib/levels";

export type DashboardStats = {
  streak: number;
  mastered: number;
  total: number;
  learning: number;
  struggling: number;
  unexplored: number;
  /** The counts are the skill ladder's levels (the loop's graph, `lib/levels.ts`). */
  skill?: boolean;
};

/** The /api/graph `stats` block as the dashboard reads it; every missing
 *  counter (or a missing block) is 0. */
export function statsFromGraph(stats: Partial<GraphStats> | null | undefined): DashboardStats {
  return {
    streak: stats?.streak ?? 0,
    mastered: stats?.mastered ?? 0,
    total: stats?.total_nodes ?? 0,
    learning: stats?.learning ?? 0,
    struggling: stats?.struggling ?? 0,
    unexplored: stats?.unexplored ?? 0,
    // Only a skill graph says so, so a loop-off block reads exactly as before.
    ...((stats as { skill?: boolean } | null | undefined)?.skill ? { skill: true } : {}),
  };
}

/** UTC YYYY-MM-DD days on which some node was last studied (unparseable
 *  timestamps are skipped). */
export function activeDaysFrom(nodes: GraphNode[]): Set<string> {
  const days = new Set<string>();
  for (const n of nodes) {
    if (!n.last_studied_at) continue;
    const d = new Date(n.last_studied_at);
    if (!isNaN(d.getTime())) days.add(d.toISOString().slice(0, 10));
  }
  return days;
}

/** The legacy Upcoming panel's urgency chip for an item due at `dueIso`. */
export function assignmentUrgency(dueIso: string, nowMs: number): { chipClass: string; label: string } {
  const diffMs = new Date(dueIso).getTime() - nowMs;
  const hours = diffMs / (1000 * 60 * 60);
  const days = Math.ceil(diffMs / 86400000);
  if (hours <= 0) return { chipClass: "chip--err", label: "OVERDUE" };
  if (hours <= 24) {
    return { chipClass: "chip--err", label: hours < 1 ? "NOW" : `${Math.max(1, Math.round(hours))}H` };
  }
  return { chipClass: days <= 2 ? "chip--warn" : "chip--info", label: `${days}D` };
}

export type StreakMarkState = "done" | "today" | "missed" | "future";

/** One day of the legacy week strip: studied, today, a past miss, or ahead. */
export function streakMarkState(d: Date, today: Date, activeDays: Set<string>): StreakMarkState {
  if (activeDays.has(d.toISOString().slice(0, 10))) return "done";
  if (d.getTime() === today.getTime()) return "today";
  return d.getTime() < today.getTime() ? "missed" : "future";
}

/** The seven days of `today`'s week, Monday first (ISO). */
export function getWeekDays(today: Date): Date[] {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const dow = (start.getDay() + 6) % 7; // 0=Mon
  start.setDate(start.getDate() - dow);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

/** "just now", "5m ago", "3h ago", "yesterday", "4d ago", then the date; "—" for none. */
export function relativeTime(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "—";
  const mins = Math.round((nowMs - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}
