// @vitest-environment jsdom
// Moving between a plan's sessions from its sidebar (owner, 2026-12-06: "a bug
// when clicking between sessions"): the sidebar holds the plan while the
// asked-for session loads, and a start that answers late never overrides a
// newer move.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { midtermPlan } from "@/lib/plans/__fixtures__/plans";
import type { Plan } from "@/lib/plans/types";
import { usePlanSwitch } from "./usePlanSwitch";

/** Session 3 (today's) already open as "s-3". */
const plan: Plan = midtermPlan({ sessions: midtermPlan().sessions.map((s) => (s.index === 3 ? { ...s, session_id: "s-3" } : s)) });
const [one, , three] = plan.sessions;

type Screen = { shown: string | null; inSession: boolean; failed: boolean };

function setup(screen: Screen = { shown: "s-3", inSession: true, failed: false }) {
  let answer: { resolve: () => void; reject: (err: unknown) => void } | null = null;
  const fns = {
    openRow: vi.fn(),
    letGo: vi.fn(),
    reportError: vi.fn(),
    startSession: vi.fn((_planId: string, _index: number, _still: () => boolean) =>
      new Promise<void>((resolve, reject) => { answer = { resolve, reject }; })),
  };
  const hook = renderHook((s: Screen) => usePlanSwitch({ ...s, ...fns }), { initialProps: screen });
  const still = () => fns.startSession.mock.calls.at(-1)![2]();
  return { ...fns, ...hook, still, answer: () => answer! };
}

describe("usePlanSwitch", () => {
  it("a finished session's row: its conversation opens read-only, and the sidebar holds it raised until it is on screen", () => {
    const h = setup();
    act(() => h.result.current.openDone(plan, one));
    expect(h.openRow).toHaveBeenCalledWith({ id: "s-1", topic: "", courseId: plan.course_id, startedAt: "", open: false, kind: "plan" });
    // the screen let go of session 3 while session 1 loads: the switch holds
    h.rerender({ shown: null, inSession: true, failed: false });
    expect(h.result.current.switching).toMatchObject({ plan, index: 1, live: false });
    // session 1 is on screen: nothing to hold
    h.rerender({ shown: "s-1", inSession: true, failed: false });
    expect(h.result.current.switching).toBeNull();
  });

  it("a failed load ends the switch (its error card stands)", () => {
    const h = setup();
    act(() => h.result.current.openDone(plan, one));
    h.rerender({ shown: null, inSession: true, failed: true });
    expect(h.result.current.switching).toBeNull();
  });

  it("today's row: lets go of the screen at once, starts (resumes) it and shows it while it is still the last move", () => {
    const h = setup({ shown: "s-1", inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    expect(h.letGo).toHaveBeenCalledOnce();
    expect(h.startSession).toHaveBeenCalledWith(plan.id, 3, expect.any(Function));
    h.rerender({ shown: null, inSession: true, failed: false });
    expect(h.result.current.switching).toMatchObject({ index: 3, live: true });
    expect(h.still()).toBe(true);
  });

  it("a second click on the same start while it is on its way starts nothing more", () => {
    const h = setup({ shown: "s-1", inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    h.rerender({ shown: null, inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    expect(h.startSession).toHaveBeenCalledOnce();
    expect(h.letGo).toHaveBeenCalledOnce();
  });

  it("a start that answers after the student went back to the course is not shown (it used to pull them back in)", () => {
    const h = setup({ shown: "s-1", inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    h.rerender({ shown: null, inSession: false, failed: false });
    expect(h.result.current.switching).toBeNull();
    expect(h.still()).toBe(false);
  });

  it("a start that answers after a newer click is not shown: the newer click wins", () => {
    const h = setup({ shown: "s-1", inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    h.rerender({ shown: null, inSession: true, failed: false });
    act(() => h.result.current.openDone(plan, one));
    expect(h.still()).toBe(false);
    expect(h.result.current.switching).toMatchObject({ index: 1, live: false });
  });

  it("a start that fails says so and goes back to the session the click left, held until it is on screen", async () => {
    const h = setup({ shown: "s-1", inSession: true, failed: false });
    act(() => h.result.current.start(plan, 3));
    h.rerender({ shown: null, inSession: true, failed: false });
    const refused = new Error("409");
    await act(async () => h.answer().reject(refused));
    expect(h.reportError).toHaveBeenCalledWith(refused, "Couldn't start the plan's session.");
    expect(h.openRow).toHaveBeenCalledWith(expect.objectContaining({ id: "s-1", open: false }));
    expect(h.result.current.switching).toMatchObject({ index: 1, live: false });
  });

  it("a later session's Start now from the live one starts it", () => {
    const h = setup();
    act(() => h.result.current.start(plan, 4));
    expect(h.startSession).toHaveBeenCalledWith(plan.id, 4, expect.any(Function));
    expect(three.session_id).toBe("s-3");
  });
});
