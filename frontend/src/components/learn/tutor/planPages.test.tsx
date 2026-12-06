// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";

// The pages read plans, options and previews on mount: those stay pending here.
const pending = () => new Promise<never>(() => {});
const api = vi.hoisted(() => ({
  startPlanSession: vi.fn(), listPlans: vi.fn(), getPlanOptions: vi.fn(), previewPlan: vi.fn(), createPlan: vi.fn(), patchPlan: vi.fn(),
}));
vi.mock("@/lib/plans/api", () => api);

import { isPlanView, planCourses, usePlanPages } from "./planPages";
import type { EnrolledCourse } from "@/lib/api";
import { paletteFor } from "@/lib/data";
import { midtermPlan } from "@/lib/plans/__fixtures__/plans";

afterEach(() => { cleanup(); vi.resetAllMocks(); });
beforeEach(() => { api.listPlans.mockImplementation(pending); api.getPlanOptions.mockImplementation(pending); api.previewPlan.mockImplementation(pending); });

const course = (id: string, code: string, color: string | null = null) =>
  ({ course_id: id, course_code: code, course_name: `${code} name`, color }) as EnrolledCourse;

function setup(courseId: string | null = "cs") {
  const deps = { setView: vi.fn(), closeDrawer: vi.fn(), showCourse: vi.fn(), openSession: vi.fn() };
  const hook = renderHook(() => usePlanPages({ userId: "u1", courses: [course("cs", "CS 112", "var(--info)"), course("ma", "")], courseId, nodes: [], edges: [], ...deps }));
  return { ...deps, hook };
}

describe("the Tutor's plan pages", () => {
  it("knows its two views", () => {
    expect(isPlanView("plans")).toBe(true);
    expect(isPlanView("newPlan")).toBe(true);
    expect(isPlanView("course")).toBe(false);
  });

  it("gives each course its code and sidebar colour: its own, else its id's palette pick, never its place", () => {
    expect(planCourses([course("cs", "CS 112", "var(--info)"), course("ma", "")]).map((c) => [c.code, c.color])).toEqual([
      ["CS 112", "var(--info)"], [" name", paletteFor("ma")],
    ]);
    expect(planCourses([course("ma", "")])[0].color).toBe(paletteFor("ma"));
  });

  it("showPlans and showNewPlan change the view and close the drawer", () => {
    const { hook, setView, closeDrawer } = setup();
    act(() => hook.result.current.showPlans());
    expect(setView).toHaveBeenLastCalledWith("plans");
    act(() => hook.result.current.showNewPlan("ma"));
    expect(setView).toHaveBeenLastCalledWith("newPlan");
    expect(closeDrawer).toHaveBeenCalledTimes(2);
  });

  it("renders each page; New plan is for the course it was opened for", () => {
    const { hook } = setup(null);
    render(<>{hook.result.current.render("plans")}</>);
    expect(screen.getByTestId("plans-page")).toHaveTextContent("Plans");
    act(() => hook.result.current.showNewPlan("ma"));
    const page = hook.result.current.render("newPlan") as React.ReactElement<{ courseId: string }>;
    expect(page.props.courseId).toBe("ma");
  });

  it("starting a plan session opens the tutor session it returns", async () => {
    api.startPlanSession.mockResolvedValue({ session_id: "sess-9" });
    const { hook, openSession } = setup();
    const page = hook.result.current.render("plans") as React.ReactElement<{ onStartSession: (id: string, i: number) => Promise<void>; onOpenPlan: (p: unknown) => void }>;
    await page.props.onStartSession("plan-midterm1", 3);
    expect(api.startPlanSession).toHaveBeenCalledWith("u1", "plan-midterm1", 3);
    expect(openSession).toHaveBeenCalledWith("sess-9");
    api.startPlanSession.mockRejectedValue(new Error("404"));
    await expect(page.props.onStartSession("plan-midterm1", 3)).rejects.toThrow("404");
    expect(openSession).toHaveBeenCalledTimes(1);
  });

  it("New plan carries what a start elsewhere picked", () => {
    const { hook } = setup();
    act(() => hook.result.current.showNewPlan("cs", { concept: "c-rec" }));
    const page = hook.result.current.render("newPlan") as React.ReactElement<{ pick: unknown }>;
    expect(page.props.pick).toEqual({ concept: "c-rec" });
    expect((hook.result.current.render("plans") as React.ReactElement<{ pick: unknown }>).props.pick).toBeNull();
  });

  it("opening a plan goes into its next session (started or resumed); with every session done, its course's page", async () => {
    api.startPlanSession.mockResolvedValue({ session_id: "sess-3" });
    const { hook, showCourse, openSession } = setup();
    await hook.result.current.openPlan(midtermPlan({ course_id: "cs" }));
    expect(api.startPlanSession).toHaveBeenCalledWith("u1", "plan-midterm1", 3);
    expect(openSession).toHaveBeenCalledWith("sess-3");
    expect(showCourse).not.toHaveBeenCalled();
    const done = midtermPlan({ course_id: "cs", sessions: midtermPlan().sessions.map((s) => ({ ...s, state: "done" as const })) });
    await hook.result.current.openPlan(done);
    expect(showCourse).toHaveBeenCalledWith("cs");
    expect(api.startPlanSession).toHaveBeenCalledTimes(1);
    // the plan pages get the same: a Plans card's Open; "Create, start later" shows the course page
    const page = hook.result.current.render("plans") as React.ReactElement<{ onOpenPlan: unknown; onCreated: (p: ReturnType<typeof midtermPlan>) => void }>;
    expect(page.props.onOpenPlan).toBe(hook.result.current.openPlan);
    page.props.onCreated(midtermPlan({ course_id: "ma" }));
    expect(showCourse).toHaveBeenCalledWith("ma");
  });
});
