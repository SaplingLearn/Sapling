// @vitest-environment jsdom
/** The open tutor session's plan (Today's plan's chip, minutes and goal strip). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({
  listPlans: vi.fn(), getPlanOptions: vi.fn(), previewPlan: vi.fn(),
  createPlan: vi.fn(), patchPlan: vi.fn(), startPlanSession: vi.fn(),
}));
vi.mock("@/lib/plans/api", () => api);

import { finishedPlan, midtermPlan, midtermSessions, planNodes } from "@/lib/plans/__fixtures__/plans";
import { sessionPlanOf, useSessionPlan, type PlanRefresh } from "./useSessionPlan";

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const NODES = planNodes();
/** Board 1's plan with session 3 running as tutor session `s-3`. */
const running = () => midtermPlan({ sessions: midtermSessions().map((s) => (s.index === 3 ? { ...s, session_id: "s-3" } : s)) });

describe("sessionPlanOf", () => {
  it("finds the plan that lists the session, with its concepts named and levelled off the graph", () => {
    const ctx = sessionPlanOf([finishedPlan(), running()], "s-3", NODES);
    expect(ctx?.plan.target.title).toBe("Midterm 1");
    expect(ctx?.session.index).toBe(3);
    expect(ctx?.concepts.get("c-rec")).toEqual({ name: "Recursion", score: 0.52 });
    expect(ctx?.concepts.get("c-stack")).toEqual({ name: "The call stack", score: null });
    expect([...(ctx?.concepts.keys() ?? [])]).toEqual(running().concept_ids);
  });

  it("is null for a session no plan runs, no session, or no plans", () => {
    expect(sessionPlanOf([running()], "free-chat", NODES)).toBeNull();
    expect(sessionPlanOf([running()], null, NODES)).toBeNull();
    expect(sessionPlanOf(null, "s-3", NODES)).toBeNull();
  });
});

describe("useSessionPlan", () => {
  type Props = { sessionId: string | null; refresh: PlanRefresh };
  const hook = (sessionId: string | null, refresh: PlanRefresh = { live: sessionId, closed: false }) =>
    renderHook((p: Props) => useSessionPlan("u1", p.sessionId, NODES, p.refresh), { initialProps: { sessionId, refresh } });

  it("reads every course's plans and matches the open session", async () => {
    api.listPlans.mockResolvedValue([running()]);
    const { result } = hook("s-3");
    await waitFor(() => expect(result.current.context?.session.index).toBe(3));
    expect(result.current.plans).toHaveLength(1); // the sidebar's Plans
    expect(result.current.plan?.sessions.find((s) => s.index === 3)?.session_id).toBe("s-3"); // the plan sidebar's, whole
    expect(api.listPlans).toHaveBeenCalledWith("u1", null);
  });

  it("is null for a session no plan runs, and while no session is open (the plans still read)", async () => {
    api.listPlans.mockResolvedValue([running()]);
    const { result, rerender } = hook("free-chat", { live: "free-chat", kind: "chat", closed: false });
    await waitFor(() => expect(result.current.plans).toHaveLength(1));
    expect(result.current.context).toBeNull();
    rerender({ sessionId: null, refresh: { live: null, closed: false } });
    expect(result.current.context).toBeNull();
  });

  it("reads again for a live session no plan lists yet (a plan session just started), once", async () => {
    api.listPlans.mockResolvedValueOnce([midtermPlan()]);
    const { result, rerender } = hook("free-chat", { live: "free-chat", kind: "chat", closed: false });
    await waitFor(() => expect(result.current.plans).toHaveLength(1));
    api.listPlans.mockResolvedValue([running()]);
    rerender({ sessionId: "s-3", refresh: { live: "s-3", closed: false } });
    await waitFor(() => expect(result.current.context?.session.index).toBe(3));
    expect(api.listPlans).toHaveBeenCalledTimes(2);
  });

  it("a switch to a chat, to a session its plan lists, or letting go reads nothing (owner, 2026-12-07)", async () => {
    api.listPlans.mockResolvedValue([running()]);
    const { result, rerender } = hook("s-3");
    await waitFor(() => expect(result.current.context?.session.index).toBe(3));
    rerender({ sessionId: null, refresh: { live: null, closed: false } });
    rerender({ sessionId: "chat-1", refresh: { live: "chat-1", kind: "chat", closed: false } });
    rerender({ sessionId: "old-1", refresh: { live: "old-1", kind: "session", closed: false } });
    rerender({ sessionId: "s-3", refresh: { live: "s-3", kind: "plan", closed: false } });
    await Promise.resolve();
    expect(api.listPlans).toHaveBeenCalledTimes(1);
  });

  it("reads again on a wrap-up (it moves the plan's progress), not on leaving it", async () => {
    api.listPlans.mockResolvedValue([running()]);
    const { result, rerender } = hook("s-3");
    await waitFor(() => expect(result.current.context?.session.index).toBe(3));
    rerender({ sessionId: "s-3", refresh: { live: "s-3", kind: "plan", closed: true } });
    await waitFor(() => expect(api.listPlans).toHaveBeenCalledTimes(2));
    rerender({ sessionId: null, refresh: { live: null, closed: false } });
    await Promise.resolve();
    expect(api.listPlans).toHaveBeenCalledTimes(2);
  });

  it("is null, never throws, when the read fails", async () => {
    api.listPlans.mockRejectedValue(new Error("404"));
    const { result } = hook("s-3");
    await waitFor(() => expect(api.listPlans).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(result.current.context).toBeNull();
    expect(result.current.plans).toBeNull();
  });
});
