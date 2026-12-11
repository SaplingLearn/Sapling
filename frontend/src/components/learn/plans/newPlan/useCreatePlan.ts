"use client";
// New plan's two buttons: make the plan, then start session 1 or go to the
// plan's course page. A course already holding an active plan is a 409
// (`plan_active`, docs/design/tutor-plans-backend.md): the page says so and
// links to that plan when it can find it. A note the crisis screen matched
// saves nothing: the crisis card shows instead (docs/safety/crisis-support.md).
import { useCallback, useRef, useState } from "react";
import { ApiError } from "@/lib/apiError";
import { useCrisisSupport } from "@/components/safety/CrisisSupportCard";
import { createPlan, listPlans } from "@/lib/plans/api";
import type { Plan, PlanDraft } from "@/lib/plans/types";
import { activePlan } from "@/lib/plans/usePlans";

export type CreateError =
  /** The course already has a plan in progress (that plan, when found). */
  | { kind: "active"; plan: Plan | null }
  /** The plan was not made. */
  | { kind: "failed" }
  /** The plan was made, but its first session did not start. */
  | { kind: "start"; plan: Plan }
  /** Going into the course's plan in progress ("Open it") was refused. */
  | { kind: "open"; plan: Plan };

const isPlanActive = (err: unknown) => err instanceof ApiError && err.status === 409;

async function errorOf(err: unknown, userId: string, courseId: string): Promise<CreateError> {
  if (!isPlanActive(err)) return { kind: "failed" };
  const plan = await listPlans(userId, courseId).then((plans) => activePlan(plans, courseId), () => null);
  return { kind: "active", plan };
}

export function useCreatePlan({ userId, courseId, onCreated, onStartSession }: {
  userId: string;
  courseId: string;
  onCreated: (plan: Plan) => void;
  onStartSession: (planId: string, index: number) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CreateError | null>(null);
  const running = useRef(false);
  const crisis = useCrisisSupport();
  const { intercept } = crisis;

  /** Make the plan from `draft`; `start`: then start its session 1. */
  const create = useCallback(async (draft: PlanDraft, start: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const stop = (e: CreateError) => { setError(e); setBusy(false); running.current = false; };
    let plan: Plan;
    try {
      const made = await createPlan(userId, draft);
      if (intercept(made) || !("id" in made)) {
        setBusy(false);
        running.current = false;
        return;
      }
      plan = made;
    } catch (err) {
      stop(await errorOf(err, userId, courseId));
      return;
    }
    // On success the page leaves, so the buttons stay disabled.
    if (!start) { onCreated(plan); return; }
    try {
      await onStartSession(plan.id, 1);
    } catch {
      stop({ kind: "start", plan });
    }
  }, [userId, courseId, onCreated, onStartSession, intercept]);

  /** Going into `plan` was refused: say so, with the way to try again. */
  const openFailed = useCallback((plan: Plan) => setError({ kind: "open", plan }), []);

  return { busy, error, create, openFailed, crisisDialog: crisis.dialog };
}
