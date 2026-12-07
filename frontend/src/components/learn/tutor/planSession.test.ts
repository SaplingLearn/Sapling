/** A plan session's sidebar rows and a chat's plan line (tutor/planSession.ts). */
import { describe, expect, it } from "vitest";
import { midtermPlan, midtermSessions } from "@/lib/plans/__fixtures__/plans";
import { chatPlanLine, planBarOf, planShellOf, todayRowsOf } from "./planSession";

const plan = [
  { node_id: "a", concept_name: "Arrays", kind: "review" },
  { node_id: "b", concept_name: "Big-O", kind: "new" },
  { node_id: "c", concept_name: "Calls", kind: "new" },
] as never[];
const nameOf = (id: string) => id.toUpperCase();

describe("todayRowsOf", () => {
  it("before approval: the plan session's own concepts, all still to do", () => {
    expect(todayRowsOf({ plan: null, cursor: undefined, currentNodeId: null, checked: [], checking: false, planned: ["x", "y"], nameOf }))
      .toEqual([{ nodeId: "x", name: "X", state: "todo" }, { nodeId: "y", name: "Y", state: "todo" }]);
  });
  it("leaves out a concept the graph has no name for, never a stand-in", () => {
    const known = (id: string) => (id === "x" ? "X" : "");
    expect(todayRowsOf({ plan: null, cursor: undefined, currentNodeId: null, checked: [], checking: false, planned: ["x", "gone"], nameOf: known }))
      .toEqual([{ nodeId: "x", name: "X", state: "todo" }]);
  });
  it("approved: done before the cursor, the current one (checking while its check is open), the rest to do", () => {
    const rows = todayRowsOf({ plan, cursor: 1, currentNodeId: null, checked: ["a"], checking: false, planned: [], nameOf });
    expect(rows.map((r) => r.state)).toEqual(["done", "current", "todo"]);
    const checking = todayRowsOf({ plan, cursor: 1, currentNodeId: "b", checked: ["a"], checking: true, planned: [], nameOf });
    expect(checking.map((r) => r.state)).toEqual(["done", "checking", "todo"]);
  });
});

describe("planShellOf and chatPlanLine", () => {
  const active = midtermPlan({ course_id: "c1", sessions: midtermSessions().map((s) => (s.index === 3 ? { ...s, concept_ids: ["n1"] } : s)) });
  const base = { live: true, isMobile: false, plan: active, context: { session: { index: 3 } }, plans: [active], courseId: "c1", chatTarget: { id: "n1" } };

  it("a plan session: its plan, its sidebar beside a desktop only, its session number", () => {
    expect(planShellOf({ ...base, kind: "plan" })).toMatchObject({ plan: active, side: true, sessionIndex: 3, line: null });
    expect(planShellOf({ ...base, kind: "plan", isMobile: true }).side).toBe(false);
    expect(planShellOf({ ...base, kind: "plan", live: false }).plan).toBeNull();
    expect(planShellOf({ ...base, kind: "session" })).toMatchObject({ plan: null, side: false, line: null });
  });

  it("a chat whose concept is in the active plan's next session gets the line to it", () => {
    expect(planShellOf({ ...base, kind: "chat" }).line?.session.index).toBe(3);
    expect(chatPlanLine([active], "c1", "c-trees")).toBeNull(); // in a later session
    expect(chatPlanLine([active], "c2", "n1")).toBeNull(); // another course
    expect(chatPlanLine([active], "c1", null)).toBeNull();
  });
});

describe("planBarOf (owner, 2026-12-06: the bar is a breadcrumb, course › plan)", () => {
  const p = midtermPlan();
  it("beside the sidebar: the plan's title last; the session for screen readers only; no Plan pill", () => {
    expect(planBarOf(p, 3, true, "x")).toEqual({ title: "Session 3 of 4", trail: ["Midterm 1"], titleHidden: true, pill: false });
  });
  it("no sidebar (a phone): the session shown last, after the pill; not a plan session: the title given", () => {
    expect(planBarOf(p, 3, false, "x")).toEqual({ title: "Session 3 of 4", trail: ["Midterm 1"] });
    expect(planBarOf(null, null, false, "Recursion")).toEqual({ title: "Recursion" });
  });
});

describe("planShellOf, a finished plan session's transcript", () => {
  it("keeps the plan's sidebar and its session number", () => {
    const p = midtermPlan();
    const shell = planShellOf({ kind: "session", live: false, transcript: true, isMobile: false, plan: p, context: { session: { index: 1 } }, plans: [p], courseId: null, chatTarget: null });
    expect(shell.plan).toBe(p);
    expect(shell.side).toBe(true);
    expect(shell.sessionIndex).toBe(1);
  });
});

describe("planShellOf, a switch between the plan's sessions (tutor/usePlanSwitch.ts)", () => {
  const p = midtermPlan();
  const empty = { kind: "session" as const, live: false, transcript: false, isMobile: false, plan: null, context: null, plans: [p], courseId: null, chatTarget: null };

  it("while nothing is on screen, holds the plan's sidebar with the asked-for session raised (it fell back to the Tutor sidebar)", () => {
    expect(planShellOf({ ...empty, switching: { plan: p, index: 1, live: false } })).toMatchObject({ plan: p, side: true, sessionIndex: 1, live: false });
    expect(planShellOf({ ...empty, switching: { plan: p, index: 4, live: true } })).toMatchObject({ plan: p, sessionIndex: 4, live: true });
    expect(planShellOf(empty)).toMatchObject({ plan: null, side: false, sessionIndex: null });
  });

  it("once a session is on screen, it is what the sidebar shows", () => {
    const shell = planShellOf({ ...empty, transcript: true, plan: p, context: { session: { index: 2 } }, switching: { plan: p, index: 3, live: true } });
    expect(shell).toMatchObject({ plan: p, sessionIndex: 2, live: false });
    expect(planShellOf({ ...empty, kind: "plan", live: true, plan: p, context: { session: { index: 3 } } }).live).toBe(true);
  });
});
