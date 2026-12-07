"use client";
/**
 * The plan screens' data hooks and the small pure helpers they share
 * (docs/design/tutor-plans-ui.md "Data"). Every read goes through `./api`.
 *
 * Hooks follow the Tutor's data-hook pattern (`useCourseArtifacts`): one read
 * per key, again on `refresh`, and a refresh keeps what is on screen until
 * the new read lands. A failed read says so (`failed`) and stops loading, so
 * a screen shows its failed or empty state and never spins.
 *
 * Levels are never stored on a plan: a concept's level is read off the course
 * graph (`skill`, lib/levels.ts). An ended plan's `readiness_end` is the one
 * snapshot, and the helpers read it for an ended plan ("ready at the end").
 */
import { useCallback, useEffect, useState } from "react";
import { carriesSkill, levelFor, type SkillLevel } from "@/lib/levels";
import { getPlanOptions, listPlans, previewPlan } from "./api";
import type { Plan, PlanDraft, PlanOptions, PlanPreview, PlanSession } from "./types";

/** How long New plan waits after the last change before asking for a preview. */
export const PREVIEW_DEBOUNCE_MS = 250;

/** A read's state: `data` null until it first lands (or while it failed). */
export type PlanRead<T> = { data: T | null; loading: boolean; failed: boolean; refresh: () => void };

type Held<T> = { key: string; data: T | null; failed: boolean };

/** One keyed read: `read(key)` runs once per key (null: nothing to read) and
 *  again on refresh. `read` must be stable (a module-level function): the key
 *  carries everything it reads. */
function useKeyedRead<T>(key: string | null, read: (key: string) => Promise<T>): PlanRead<T> {
  const [held, setHeld] = useState<Held<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    read(key).then(
      (data) => { if (live) setHeld({ key, data, failed: false }); },
      () => { if (live) setHeld({ key, data: null, failed: true }); },
    );
    return () => { live = false; };
  }, [key, read, nonce]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const now = key !== null && held?.key === key ? held : null;
  return { data: now?.data ?? null, loading: key !== null && !now, failed: !!now?.failed, refresh };
}

const readPlans = (key: string) => {
  const [userId, courseId] = JSON.parse(key) as [string, string | null];
  return listPlans(userId, courseId);
};
const readOptions = (key: string) => {
  const [userId, courseId] = JSON.parse(key) as [string, string];
  return getPlanOptions(userId, courseId);
};

/** The student's plans: every course's with `courseId` null, else that course's. */
export function usePlans(userId: string | null | undefined, courseId: string | null): PlanRead<Plan[]> {
  return useKeyedRead(userId ? JSON.stringify([userId, courseId]) : null, readPlans);
}

/** What New plan offers for a course ("Studying for", the pre-filled settings). */
export function usePlanOptions(userId: string | null | undefined, courseId: string | null): PlanRead<PlanOptions> {
  return useKeyedRead(userId && courseId ? JSON.stringify([userId, courseId]) : null, readOptions);
}

/**
 * "Your plan": the plan the draft would make, asked for 250ms after the last
 * change. While a new preview loads, the last good one stays (`loading`
 * true); a failed one keeps it too, with `failed` true. A null draft is no
 * preview.
 */
export function usePlanPreview(userId: string | null | undefined, draft: PlanDraft | null) {
  const key = userId && draft ? JSON.stringify(draft) : null;
  const [held, setHeld] = useState<{ key: string; data: PlanPreview | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!userId || key === null) return;
    let live = true;
    const timer = setTimeout(() => {
      previewPlan(userId, JSON.parse(key) as PlanDraft).then(
        (data) => { if (live) setHeld({ key, data, failed: false }); },
        () => { if (live) setHeld((prev) => ({ key, data: prev?.data ?? null, failed: true })); },
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [userId, key]);
  if (key === null) return { data: null, loading: false, failed: false };
  return { data: held?.data ?? null, loading: held?.key !== key, failed: held?.key === key && held.failed };
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** A concept's belief by id (null: not started). */
export type SkillById = ReadonlyMap<string, number | null>;

/** The graph's beliefs by concept: the learner model's `skill` on a skill
 *  graph (null: not started), else the map's stored score (0: not started). */
export function skillByIdOf(nodes: readonly { id: string; mastery_score: number; skill?: number | null; is_subject_root?: boolean }[]): SkillById {
  const out = new Map<string, number | null>();
  for (const n of nodes) {
    if (n.is_subject_root) continue;
    out.set(n.id, carriesSkill(n) ? n.skill ?? null : n.mastery_score > 0 ? n.mastery_score : null);
  }
  return out;
}

/** A plan's belief per concept: an ended plan's snapshot, else the graph's today. */
function beliefOf(plan: Pick<Plan, "readiness_end">, skillById: SkillById) {
  const end = plan.readiness_end;
  return (id: string): number | null => (end ? end[id] ?? null : skillById.get(id) ?? null);
}

/** The course's active plan (the newest, as the list orders them), or null. */
export function activePlan(plans: readonly Plan[] | null, courseId: string | null): Plan | null {
  return plans?.find((p) => p.status === "active" && p.course_id === courseId) ?? null;
}

/** How many of the plan's concepts are Proficient ("2 of 6 ready"); an ended
 *  plan counts its snapshot ("4 of 5 ready at the end"). */
export function planReadyCount(plan: Pick<Plan, "concept_ids" | "readiness_end">, skillById: SkillById): number {
  const belief = beliefOf(plan, skillById);
  return plan.concept_ids.filter((id) => levelFor(belief(id)) === "profic").length;
}

/** A concept with its level, as the readiness key and the session rows draw it. */
export type ConceptLevel = { id: string; name: string; level: SkillLevel; score: number | null };

/** Concepts with their names and levels, in the order given (an ended plan reads its snapshot). */
export function planConceptLevels(
  ids: readonly string[], plan: Pick<Plan, "readiness_end">, skillById: SkillById, nameOf: (id: string) => string,
): ConceptLevel[] {
  const belief = beliefOf(plan, skillById);
  return ids.map((id) => ({ id, name: nameOf(id), level: levelFor(belief(id)), score: belief(id) }));
}

/** The session to do next: an active plan's first not done; null otherwise. */
export function nextSession(plan: Pick<Plan, "status" | "sessions">): PlanSession | null {
  if (plan.status !== "active") return null;
  return plan.sessions.find((s) => s.state === "next") ?? plan.sessions.find((s) => s.state !== "done") ?? null;
}

/** A session's start control: "Start session 2", or "Continue session 2"
 *  once its tutor session is open (start resumes it). */
export const startLabel = (session: Pick<PlanSession, "index" | "session_id">) =>
  `${session.session_id ? "Continue" : "Start"} session ${session.index}`;

/** An ISO date as a local calendar day; null when unreadable. A plain date
 *  ("2026-12-08", a plan's day) is that calendar day; a timestamp (a plan's
 *  `ended_at`) is the student's local day of that instant, never the date
 *  part of its UTC string (9pm in Boston is still that day there). */
export function planDayOf(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Dates in the student's locale (as tutor/sessions.ts and coursePlanCopy.ts
// write them): "Mon" and "Dec 8", joined as "Mon Dec 8".
const weekday = (d: Date) => d.toLocaleDateString(undefined, { weekday: "short" });
const monthDay = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Whether an ISO date is `today`'s calendar day (null `today`: never). */
export function isPlanToday(iso: string | null, today: Date | null = new Date()): boolean {
  const d = iso ? planDayOf(iso) : null;
  return !!d && !!today && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
}

/** A planned day: "Today", else "Mon Dec 8" ("" when unreadable); null `today` never says "Today". */
export function fmtPlanDay(iso: string, today: Date | null = new Date()): string {
  if (isPlanToday(iso, today)) return "Today";
  const d = planDayOf(iso);
  return d ? `${weekday(d)} ${monthDay(d)}` : "";
}

/** A day without its weekday: "Nov 20" ("" when unreadable). */
export function fmtPlanDate(iso: string): string {
  const d = planDayOf(iso);
  return d ? monthDay(d) : "";
}

/** The weekday's micro-label for a date tile: "MON" ("" when unreadable). */
export function planWeekday(iso: string): string {
  const d = planDayOf(iso);
  return d ? weekday(d).toUpperCase() : "";
}
