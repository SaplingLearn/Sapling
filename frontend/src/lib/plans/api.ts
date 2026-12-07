/**
 * Plan client calls: one function per route of the backend's plan layer
 * (`/api/learn/plans`, docs/design/tutor-plans-ui.md "Data"); the shapes are
 * `./types`. Same conventions as the learn-loop calls in `lib/api.ts`: a read
 * names the student in its query (`user_id`), a write in its body.
 *
 * A failed request rejects: every caller shows its failed state, never a
 * crash or a spinner.
 *
 * Every call but the list read sends `tz_offset_min` (the browser's
 * `getTimezoneOffset()`: minutes behind UTC), so the backend's "today" for a
 * plan is the student's local day, as the dates here are compared. It is a
 * transport detail: not part of `./types`.
 */
import { fetchJSON } from "@/lib/api";
import type { CrisisSupport } from "@/lib/crisisSupport";

import type { Plan, PlanDraft, PlanList, PlanOptions, PlanPatch, PlanPreview, PlanSessionStart } from "./types";

const BASE = "/api/learn/plans";
const planPath = (planId: string) => `${BASE}/${encodeURIComponent(planId)}`;
/** The student's offset from UTC, read at each call (it moves with daylight saving). */
const tzOffsetMin = () => new Date().getTimezoneOffset();
const send = (method: "POST" | "PATCH", body: Record<string, unknown>): RequestInit => ({
  method,
  body: JSON.stringify({ ...body, tz_offset_min: tzOffsetMin() }),
});

/** Every plan of the student's (one course's with `courseId`): active first, then ended, newest first in each. */
export const listPlans = async (userId: string, courseId?: string | null): Promise<Plan[]> => {
  const params = new URLSearchParams({ user_id: userId });
  if (courseId) params.set("course_id", courseId);
  const r = await fetchJSON<PlanList>(`${BASE}?${params}`);
  return r.plans ?? [];
};

/** What New plan offers under "Studying for", and its pre-filled choices. */
export const getPlanOptions = (userId: string, courseId: string) =>
  fetchJSON<PlanOptions>(
    `${BASE}/options?${new URLSearchParams({ user_id: userId, course_id: courseId, tz_offset_min: String(tzOffsetMin()) })}`,
  );

/** The plan a draft would make ("Your plan"); nothing is saved. */
export const previewPlan = (userId: string, draft: PlanDraft) =>
  fetchJSON<PlanPreview>(`${BASE}/preview`, send("POST", { user_id: userId, ...draft }));

/** A write whose note the crisis screen matched answers with the card
 *  (docs/safety/crisis-support.md) instead of the plan: nothing was saved. */
export type PlanOrCrisis = Plan | { crisis_support: CrisisSupport; reply: string };

/** Make the plan. */
export const createPlan = (userId: string, draft: PlanDraft) =>
  fetchJSON<PlanOrCrisis>(BASE, send("POST", { user_id: userId, ...draft }));

/** Edit an active plan, or stop it (`{ status: "stopped" }`). */
export const patchPlan = (userId: string, planId: string, patch: PlanPatch) =>
  fetchJSON<PlanOrCrisis>(planPath(planId), send("PATCH", { user_id: userId, ...patch }));

/** Open (or resume) the tutor session for one of the plan's sessions (1-based `index`). */
export const startPlanSession = (userId: string, planId: string, index: number) =>
  fetchJSON<PlanSessionStart>(`${planPath(planId)}/sessions/${index}/start`, send("POST", { user_id: userId }));
