// The plan sidebar's numbers (board 13): the exam's countdown, the sessions'
// concepts, and the foot's readiness.
import { describe, expect, it } from "vitest";
import { MIDTERM_SKILLS, finishedPlan, midtermPlan, nameOf } from "@/lib/plans/__fixtures__/plans";
import {
  conceptCount, countdownWords, daysTo, levelsLabel, milestoneOf, planReadiness, sessionConcepts, sessionsLine,
} from "./planSidebarModel";

describe("countdownWords (the exam's, by the student's local day)", () => {
  const at = (d: number, h = 12) => new Date(2025, 11, d, h);
  it("counts whole local days, whatever the hour", () => {
    expect(countdownWords("2025-12-10", at(2))).toBe("in 8 days");
    expect(countdownWords("2025-12-10", at(9, 0))).toBe("tomorrow");
    expect(countdownWords("2025-12-10", at(9, 23))).toBe("tomorrow");
    expect(countdownWords("2025-12-10", at(10, 23))).toBe("today");
  });
  it("once past: yesterday, then days ago; unreadable: nothing", () => {
    expect(countdownWords("2025-12-10", at(11))).toBe("yesterday");
    expect(countdownWords("2025-12-10", at(14))).toBe("4 days ago");
    expect(countdownWords("someday", at(1))).toBeNull();
  });
  it("crosses a month and a daylight-saving change as whole days", () => {
    expect(daysTo("2026-03-10", new Date(2026, 2, 7, 22))).toBe(3);
    expect(daysTo("2026-01-02", new Date(2025, 11, 30))).toBe(3);
  });
});

describe("milestoneOf", () => {
  it("an exam or an assignment with a day; nothing for a course or own pick, or without a day", () => {
    expect(milestoneOf(midtermPlan())).toEqual({ kind: "exam", title: "Midterm 1", date: "2025-12-10" });
    const p = midtermPlan();
    expect(milestoneOf({ target: { ...p.target, kind: "assignment" } })?.kind).toBe("assignment");
    expect(milestoneOf({ target: { ...p.target, kind: "course" } })).toBeNull();
    expect(milestoneOf({ target: { ...p.target, date: null } })).toBeNull();
  });
});

describe("sessionConcepts", () => {
  it("the session's concepts with their levels, in order; a nameless one is left out", () => {
    const plan = midtermPlan();
    const s = { concept_ids: ["c-rec", "c-gone", "c-stack"] };
    const named = (id: string) => (id === "c-gone" ? "" : nameOf(id));
    expect(sessionConcepts(s, plan, MIDTERM_SKILLS, named).map((c) => [c.name, c.level])).toEqual([
      ["Recursion", "develop"], ["The call stack", "not_started"],
    ]);
  });
  it("an ended plan reads its snapshot, not today's graph", () => {
    const plan = finishedPlan();
    expect(sessionConcepts(plan.sessions[0], plan, new Map(), () => "Q1")[0].level).toBe("profic");
  });
});

describe("planReadiness (the line under the title)", () => {
  it("counts the plan's concepts, the Proficient ones ready, and names its next session", () => {
    const r = planReadiness(midtermPlan(), MIDTERM_SKILLS);
    expect(r).toEqual({ total: 6, ready: 2, sessions: 4, next: 3 });
    expect(sessionsLine(r)).toBe("Session 3 of 4");
  });
  it("a concept the graph has lost still counts toward the total, never as ready (the course page counts the same)", () => {
    const plan = midtermPlan({ concept_ids: [...midtermPlan().concept_ids, "c-gone"] });
    expect(planReadiness(plan, MIDTERM_SKILLS)).toMatchObject({ total: 7, ready: 2 });
  });
  it("an ended plan counts its snapshot", () => {
    expect(planReadiness(finishedPlan(), new Map())).toMatchObject({ total: 5, ready: 4, next: null });
  });
  it("says the sessions as they stand: not started, all done", () => {
    expect(sessionsLine({ sessions: 4, next: 1 })).toBe("Session 1 of 4");
    expect(sessionsLine(planReadiness(finishedPlan(), new Map()))).toBe("All 4 sessions done");
    expect(sessionsLine({ sessions: 1, next: null })).toBe("The session is done");
  });
});

describe("words", () => {
  it("counts and level lists", () => {
    expect(conceptCount(1)).toBe("1 concept");
    expect(conceptCount(6)).toBe("6 concepts");
    expect(levelsLabel(["not_started", "profic", "not_started"])).toBe("1 Proficient, 2 Not started");
  });
});
