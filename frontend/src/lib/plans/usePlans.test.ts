// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({
  listPlans: vi.fn(), getPlanOptions: vi.fn(), previewPlan: vi.fn(),
  createPlan: vi.fn(), patchPlan: vi.fn(), startPlanSession: vi.fn(),
}));
vi.mock("./api", () => api);

import {
  activePlan, fmtPlanDate, fmtPlanDay, isPlanToday, nextSession, planConceptLevels, planReadyCount, planWeekday,
  PREVIEW_DEBOUNCE_MS, skillByIdOf, usePlanOptions, usePlanPreview, usePlans,
} from "./usePlans";
import {
  CS112, FIXTURE_TODAY, MA242, MIDTERM_SKILLS, finishedPlan, midtermPlan, nameOf, planNodes, planOptions, planPreview, stoppedPlan,
} from "./__fixtures__/plans";
import type { PlanDraft } from "./types";

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });

const draft = (over: Partial<PlanDraft> = {}): PlanDraft => ({
  course_id: CS112, target: { kind: "exam", ref_id: "exam-mid1" }, concept_ids: ["c-rec"], session_count: 4,
  dates: [], check_in: true, practice_exam: true, note: "", ...over,
});

describe("plan helpers", () => {
  it("finds the course's active plan, never an ended one or another course's", () => {
    const plans = [stoppedPlan({ course_id: CS112 }), finishedPlan(), midtermPlan(), midtermPlan({ id: "other", course_id: MA242 })];
    expect(activePlan(plans, CS112)?.id).toBe("plan-midterm1");
    expect(activePlan(plans, MA242)?.id).toBe("other");
    expect(activePlan(plans, "nope")).toBeNull();
    expect(activePlan(null, CS112)).toBeNull();
  });

  it("counts the Proficient concepts (board 1: 2 of 6 ready)", () => {
    expect(planReadyCount(midtermPlan(), MIDTERM_SKILLS)).toBe(2);
    expect(planReadyCount(midtermPlan(), new Map())).toBe(0);
  });

  it("an ended plan counts its snapshot (board 10: 4 of 5 ready at the end)", () => {
    expect(planReadyCount(finishedPlan(), new Map([["c-q5", 0.99]]))).toBe(4);
    expect(planReadyCount(stoppedPlan(), new Map())).toBe(0);
  });

  it("reads the graph's beliefs: skill on a skill graph, the stored score otherwise", () => {
    const skills = skillByIdOf(planNodes());
    expect(skills.get("c-bigo")).toBe(0.86);
    expect(skills.get("c-stack")).toBeNull();
    const mapOnly = skillByIdOf([{ id: "a", mastery_score: 0.5 }, { id: "b", mastery_score: 0 }, { id: "r", mastery_score: 1, is_subject_root: true }]);
    expect([...mapOnly.entries()]).toEqual([["a", 0.5], ["b", null]]);
  });

  it("names each concept's level, in the order given", () => {
    const rows = planConceptLevels(["c-rec", "c-stack", "c-lists"], midtermPlan(), MIDTERM_SKILLS, nameOf);
    expect(rows.map((r) => [r.name, r.level])).toEqual([
      ["Recursion", "develop"], ["The call stack", "not_started"], ["Linked lists", "novice"],
    ]);
  });

  it("the next session is the active plan's first not done", () => {
    expect(nextSession(midtermPlan())?.index).toBe(3);
    const noNext = midtermPlan({ sessions: midtermPlan().sessions.map((s) => (s.state === "next" ? { ...s, state: "upcoming" } : s)) });
    expect(nextSession(noNext)?.index).toBe(3);
    expect(nextSession(stoppedPlan())).toBeNull();
    expect(nextSession(finishedPlan())).toBeNull();
  });

  it("formats a planned day as the boards do", () => {
    expect(fmtPlanDay("2025-12-05", FIXTURE_TODAY)).toBe("Today");
    expect(fmtPlanDay("2025-12-08", FIXTURE_TODAY)).toBe("Mon Dec 8");
    expect(fmtPlanDay(new Date(2025, 11, 1, 19).toISOString(), FIXTURE_TODAY)).toBe("Mon Dec 1");
    expect(fmtPlanDay("soon", FIXTURE_TODAY)).toBe("");
    expect(fmtPlanDate("2025-11-20")).toBe("Nov 20");
    expect(planWeekday("2025-12-10")).toBe("WED");
    expect(isPlanToday(null, FIXTURE_TODAY)).toBe(false);
  });

  it("dates a timestamp by the student's local day, never its UTC date part", () => {
    // 9:30pm local on Nov 20: in any zone west of UTC its ISO string reads Nov 21
    const lateEvening = new Date(2025, 10, 20, 21, 30).toISOString();
    expect(fmtPlanDate(lateEvening)).toBe("Nov 20");
    expect(fmtPlanDay(lateEvening, null)).toBe("Thu Nov 20");
    expect(isPlanToday(lateEvening, new Date(2025, 10, 20, 9))).toBe(true);
    const earlyMorning = new Date(2025, 10, 20, 0, 30).toISOString();
    expect(fmtPlanDate(earlyMorning)).toBe("Nov 20");
  });
});

describe("usePlans / usePlanOptions", () => {
  it("reads the plans once per student and course", async () => {
    api.listPlans.mockResolvedValue([midtermPlan()]);
    const { result } = renderHook(() => usePlans("u1", CS112));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current).toMatchObject({ loading: false, failed: false });
    expect(api.listPlans).toHaveBeenCalledWith("u1", CS112);
  });

  it("a failed read stops loading and says so (the backend 404s today)", async () => {
    api.listPlans.mockRejectedValue(new Error("404"));
    const { result } = renderHook(() => usePlans("u1", null));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current).toMatchObject({ data: null, loading: false });
    expect(api.listPlans).toHaveBeenCalledWith("u1", null);
  });

  it("refresh reads again and keeps what is on screen until it lands", async () => {
    api.listPlans.mockResolvedValueOnce([midtermPlan()]);
    const { result } = renderHook(() => usePlans("u1", CS112));
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    let resolve!: (v: unknown) => void;
    api.listPlans.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    act(() => result.current.refresh());
    expect(result.current.data).toHaveLength(1);
    await act(async () => resolve([midtermPlan(), finishedPlan()]));
    expect(result.current.data).toHaveLength(2);
  });

  it("reads nothing without a student", () => {
    const { result } = renderHook(() => usePlans(null, CS112));
    expect(result.current).toMatchObject({ data: null, loading: false, failed: false });
    expect(api.listPlans).not.toHaveBeenCalled();
  });

  it("reads a course's options", async () => {
    api.getPlanOptions.mockResolvedValue(planOptions());
    const { result } = renderHook(() => usePlanOptions("u1", CS112));
    await waitFor(() => expect(result.current.data?.default_index).toBe(0));
    expect(api.getPlanOptions).toHaveBeenCalledWith("u1", CS112);
  });
});

describe("usePlanPreview", () => {
  it("asks 250ms after the last change, and keeps the last good preview while the next loads", async () => {
    vi.useFakeTimers();
    const first = planPreview();
    const second = planPreview({ concept_ids: ["c-rec"] });
    api.previewPlan.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { result, rerender } = renderHook(({ d }) => usePlanPreview("u1", d), { initialProps: { d: draft() } });
    expect(result.current).toMatchObject({ data: null, loading: true });
    await act(async () => { vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS - 1); });
    expect(api.previewPlan).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(api.previewPlan).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ data: first, loading: false, failed: false });

    // two quick changes: one request, for the last; the first preview stays meanwhile
    rerender({ d: draft({ session_count: 3 }) });
    await act(async () => { vi.advanceTimersByTime(100); });
    rerender({ d: draft({ session_count: 5 }) });
    expect(result.current).toMatchObject({ data: first, loading: true });
    await act(async () => { vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS); });
    expect(api.previewPlan).toHaveBeenCalledTimes(2);
    expect(api.previewPlan).toHaveBeenLastCalledWith("u1", draft({ session_count: 5 }));
    expect(result.current).toMatchObject({ data: second, loading: false });
  });

  it("a failed preview keeps the last good one and says so", async () => {
    vi.useFakeTimers();
    api.previewPlan.mockResolvedValueOnce(planPreview()).mockRejectedValueOnce(new Error("404"));
    const { result, rerender } = renderHook(({ d }) => usePlanPreview("u1", d), { initialProps: { d: draft() } });
    await act(async () => { vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS); });
    rerender({ d: draft({ note: "go slow" }) });
    await act(async () => { vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS); });
    expect(result.current).toMatchObject({ data: planPreview(), loading: false, failed: true });
  });

  it("no draft is no preview", () => {
    const { result } = renderHook(() => usePlanPreview("u1", null));
    expect(result.current).toEqual({ data: null, loading: false, failed: false });
  });
});
