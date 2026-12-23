import type { SeedStageKey } from "@/lib/types";

/**
 * The stages every seed runs, cloud and local alike, in order
 * (docs/design/seed-unification.md §3). The twin of the backend's
 * `services/account_seed/stages.py::STAGES`: same keys, same order, same
 * labels. A run may skip `wipe` (a local seed with nothing to clear) but never
 * goes back.
 */
export const SEED_STAGES: ReadonlyArray<{ key: SeedStageKey; label: string }> = [
  { key: "prepare", label: "Checking the account" },
  { key: "wipe", label: "Clearing old study data" },
  { key: "courses", label: "Enrolling in courses" },
  { key: "coursework", label: "Writing materials and coursework" },
  { key: "study", label: "Writing quizzes, flashcards, guides and tutor history" },
  { key: "finish", label: "Finishing up" },
];

export type StageStatus = "done" | "current" | "todo" | "failed" | "skipped";

export interface StageView {
  key: SeedStageKey;
  label: string;
  status: StageStatus;
}

export function isSeedStage(key: unknown): key is SeedStageKey {
  return SEED_STAGES.some((s) => s.key === key);
}

/**
 * Each stage's status, given the stage a run is on.
 *
 * - `current` null and not `done`: nothing has started, every stage is to do.
 * - `done`: the run finished; every stage is done.
 * - `failed`: the run stopped at `current` (or, with no current stage, at
 *   the first one).
 * - `skipWipe`: `wipe` is skipped rather than done or to do.
 *
 * An unknown `current` (a newer backend's stage) reads as "not started".
 */
export function stageStatuses(
  current: SeedStageKey | string | null | undefined,
  { skipWipe = false, done = false, failed = false }: { skipWipe?: boolean; done?: boolean; failed?: boolean } = {},
): StageView[] {
  const known = isSeedStage(current) ? current : null;
  let at = known ? SEED_STAGES.findIndex((s) => s.key === known) : -1;
  if (failed && at < 0) at = 0;
  return SEED_STAGES.map(({ key, label }, i) => {
    if (key === "wipe" && skipWipe) return { key, label, status: "skipped" as const };
    let status: StageStatus;
    if (done) status = "done";
    else if (i < at) status = "done";
    else if (i === at) status = failed ? "failed" : "current";
    else status = "todo";
    return { key, label, status };
  });
}

/**
 * The cloud seed is ONE synchronous request: the server says nothing until it
 * is over. So the admin dialog moves through the stages on a typical run's
 * timetable instead, and holds on the last writing stage until the answer
 * comes; `finish` is only ever shown done, never guessed. Milliseconds from
 * the start at which each stage begins.
 */
export const OPTIMISTIC_SCHEDULE_MS: ReadonlyArray<readonly [SeedStageKey, number]> = [
  ["prepare", 0],
  ["wipe", 700],
  ["courses", 2500],
  ["coursework", 4500],
  ["study", 8000],
];

/** The stage an un-reporting run is most likely on, `elapsedMs` in. */
export function optimisticStage(elapsedMs: number): SeedStageKey {
  let stage: SeedStageKey = "prepare";
  for (const [key, at] of OPTIMISTIC_SCHEDULE_MS) if (elapsedMs >= at) stage = key;
  return stage;
}

/** "0:07", "1:15", "12:03": an elapsed time a person reads at a glance. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
