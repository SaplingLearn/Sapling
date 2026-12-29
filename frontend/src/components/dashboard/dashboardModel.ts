import type { GraphStats } from "@/lib/types";

/** The dashboard's graph counters (the wire's `total_nodes` is `total`). */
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
