import { describe, expect, it } from "vitest";
import { FIXTURE_TODAY, MA242, finishedPlan, midtermPlan, stoppedPlan } from "@/lib/plans/__fixtures__/plans";
import type { PlanSession } from "@/lib/plans/types";
import { ALL_COURSES, endedLine, filterPlans, isPlanNow, planMeta, plansCount, startAction } from "./model";

const withNext = (date: string | null, started = true): PlanSession[] =>
  midtermPlan().sessions.map((s, i) => ({
    ...s, state: i < 2 && started ? "done" : i === (started ? 2 : 0) ? "next" : "upcoming", date: i === (started ? 2 : 0) ? date : s.date,
    ...(started ? {} : { session_id: null, finished_at: null }),
  }));

describe("Plans page words (board 10)", () => {
  it("says what a plan is for and how many sessions, a date as a fact", () => {
    expect(planMeta(midtermPlan())).toBe("Exam on Wed Dec 10 · 4 sessions");
    expect(planMeta(midtermPlan({ target: { kind: "exam", ref_id: "x", title: "X", date: "2025-12-05", concept_ids: [] } }))).toBe("Exam on Fri Dec 5 · 4 sessions");
    expect(planMeta(midtermPlan({ target: { kind: "assignment", ref_id: "p", title: "P", date: null, concept_ids: [] } }))).toBe("Assignment · 4 sessions");
    expect(planMeta(midtermPlan({ target: { kind: "course", ref_id: null, title: "Whole course", date: null, concept_ids: [] } }))).toBe("Your own pace · 4 sessions");
    expect(planMeta({ ...midtermPlan({ target: { kind: "custom", ref_id: null, title: "Mine", date: null, concept_ids: [] } }), sessions: midtermPlan().sessions.slice(0, 1) })).toBe("Your own pace · 1 session");
  });

  it("picks the start: today's leads, a later day starts early, otherwise the session's number", () => {
    expect(startAction(midtermPlan(), FIXTURE_TODAY)).toEqual({ index: 3, label: "Start session 3", primary: true });
    expect(startAction(midtermPlan({ sessions: withNext("2025-12-09") }), FIXTURE_TODAY)).toEqual({ index: 3, label: "Start early", primary: false });
    expect(startAction(midtermPlan({ sessions: withNext("2025-12-04") }), FIXTURE_TODAY)).toEqual({ index: 3, label: "Start session 3", primary: false });
    expect(startAction(midtermPlan({ sessions: withNext(null) }), FIXTURE_TODAY)).toEqual({ index: 3, label: "Start session 3", primary: false });
    expect(startAction(midtermPlan({ sessions: withNext("2025-12-09", false) }), FIXTURE_TODAY)).toEqual({ index: 1, label: "Start session 1", primary: false });
    expect(startAction(finishedPlan(), FIXTURE_TODAY)).toBeNull();
    // a session already open is continued, not started again
    const open = midtermPlan().sessions.map((s) => (s.index === 3 ? { ...s, session_id: "s-3" } : s));
    expect(startAction(midtermPlan({ sessions: open }), FIXTURE_TODAY)).toEqual({ index: 3, label: "Continue session 3", primary: true });
    // ...on a later day too: an open session is never "Start early" (hardcode audit: CS101's open session 2)
    const openLater = withNext("2025-12-09").map((s) => (s.index === 3 ? { ...s, session_id: "s-3" } : s));
    expect(startAction(midtermPlan({ sessions: openLater }), FIXTURE_TODAY)).toEqual({ index: 3, label: "Continue session 3", primary: false });
  });

  it("knows the plan with a session today", () => {
    expect(isPlanNow(midtermPlan(), FIXTURE_TODAY)).toBe(true);
    expect(isPlanNow(midtermPlan({ sessions: withNext("2025-12-09") }), FIXTURE_TODAY)).toBe(false);
    expect(isPlanNow(stoppedPlan(), FIXTURE_TODAY)).toBe(false);
  });

  it("says how an ended plan went", () => {
    expect(endedLine(finishedPlan())).toBe("4 sessions · Nov 12 to Nov 20");
    expect(endedLine(stoppedPlan())).toBe("Stopped after 1 of 3 sessions · Nov 6");
    const oneDay = finishedPlan({ sessions: finishedPlan().sessions.slice(3) });
    expect(endedLine(oneDay)).toBe("1 session · Nov 20");
  });

  it("filters by course and counts plans", () => {
    const plans = [midtermPlan(), stoppedPlan()];
    expect(filterPlans(plans, ALL_COURSES)).toHaveLength(2);
    expect(filterPlans(plans, MA242).map((p) => p.id)).toEqual(["plan-quiz3"]);
    expect(plansCount(1)).toBe("1 plan");
    expect(plansCount(3)).toBe("3 plans");
  });
});
