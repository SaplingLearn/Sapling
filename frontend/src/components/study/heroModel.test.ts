import { describe, expect, it } from "vitest";
import type { PlannedConcept } from "@/lib/quiz/types";
import type { StudyReadiness } from "@/lib/studyApi";
import { focusHeading, focusNote, focusReason, forecastCount, forecastLine, paceLine, readyTitle, segmentLabel, trendLine } from "./heroModel";
import { readyCount, type Concept, type Status } from "./studyModel";

const TODAY = new Date(2026, 10, 8, 12);
const iso = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
const concept = (id: string, st: Status, m = 50, gap = ""): Concept => ({
  id, name: id, st, m, lastStudied: null, pre: [], post: [], step: 0, group: "G", gap, weekDelta: 0,
});
const planned = (over: Partial<PlannedConcept>): PlannedConcept =>
  ({ node_id: "x", concept_name: "x", course_id: "c1", reason: "ready", p_known: 0.5, band: "develop", due_at: null, open_misconceptions: 0, ...over });

describe("readiness", () => {
  it("counts the ready (proficient) concepts, and says so", () => {
    const count = readyCount([concept("a", "mastered"), concept("b", "progress"), concept("c", "mastered")]);
    expect(count).toEqual({ ready: 2, total: 3 });
    expect(readyTitle(count)).toBe("2 of 3 concepts ready");
    expect(readyTitle({ ready: 0, total: 1 })).toBe("0 of 1 concept ready");
    expect(readyTitle({ ready: 0, total: 0 })).toBeNull();
  });

  it("names the bar by its states, in the ladder's words on a skill graph", () => {
    expect(segmentLabel([concept("a", "mastered"), concept("b", "new"), concept("c", "new")])).toBe("1 mastered, 2 not started");
    expect(segmentLabel([{ ...concept("a", "mastered"), ladder: true }])).toBe("1 proficient");
  });
});

describe("paceLine", () => {
  const exam = { iso: iso(18) }; // ten days out
  it("is how many concepts a day, never a countdown", () => {
    expect(paceLine({ ready: 3, total: 13 }, exam, TODAY)).toBe("About one concept a day gets you to all 13.");
    expect(paceLine({ ready: 0, total: 25 }, exam, TODAY)).toBe("About three concepts a day gets you to all 25.");
    expect(paceLine({ ready: 1, total: 3 }, exam, TODAY)).toBe("One concept every five days gets you to all 3.");
    expect(paceLine({ ready: 1, total: 3 }, { iso: iso(9) }, TODAY)).toBe("Two more concepts gets you to all 3.");
    expect(paceLine({ ready: 2, total: 3 }, { iso: iso(8) }, TODAY)).toBe("One more concept gets you to all 3.");
  });

  it("says nothing for the whole course, an exam already sat, or one with every concept ready", () => {
    expect(paceLine({ ready: 1, total: 3 }, null, TODAY)).toBeNull();
    expect(paceLine({ ready: 1, total: 3 }, { iso: iso(1) }, TODAY)).toBeNull();
    expect(paceLine({ ready: 3, total: 3 }, exam, TODAY)).toBeNull();
    expect(paceLine({ ready: 0, total: 0 }, exam, TODAY)).toBeNull();
  });
});

describe("the exam-day forecast", () => {
  const read = (skills: [string, number | null][]): StudyReadiness => ({
    assessment_id: "e2", title: "Exam 2", date: iso(18), exam_at: iso(18), readiness: 0.5, readiness_on_exam_day: 0.4,
    concepts: skills.map(([node_id, day]) => ({ node_id, skill: 0.9, skill_on_exam_day: day })),
  });

  it("counts the scope's concepts still proficient on the exam's day", () => {
    const ids = new Set(["a", "b", "c"]);
    expect(forecastCount(read([["a", 0.85], ["b", 0.7], ["c", null], ["other", 0.99]]), ids)).toEqual({ ready: 1, total: 3 });
    expect(forecastCount(read([["other", 0.99]]), ids)).toBeNull();
    expect(forecastCount(null, ids)).toBeNull();
  });

  it("says what would fade, and only when something would", () => {
    expect(forecastLine({ ready: 3, total: 7 }, { ready: 2, total: 7 })).toBe("If you stopped now, reviews would fade to about 2 of 7 by exam day.");
    expect(forecastLine({ ready: 2, total: 7 }, { ready: 2, total: 7 })).toBeNull();
    expect(forecastLine({ ready: 2, total: 7 }, null)).toBeNull();
    // A forecast over some of the concepts only is not compared with a count over all.
    expect(forecastLine({ ready: 5, total: 7 }, { ready: 3, total: 3 })).toBeNull();
  });

  it("words this week's change for the whole course", () => {
    expect(trendLine(4)).toBe("Up 4% this week.");
    expect(trendLine(-3)).toBe("Down 3% this week.");
    expect(trendLine(0)).toBeNull();
  });
});

describe("Do this next", () => {
  it("words the concept by its state", () => {
    expect(focusHeading(concept("Loops", "review"))).toBe("Clear up Loops");
    expect(focusHeading(concept("Loops", "progress"))).toBe("Keep going on Loops");
    expect(focusHeading(concept("Loops", "new"))).toBe("Start Loops");
    expect(focusHeading(concept("Loops", "mastered"))).toBe("Refresh Loops");
  });

  it("says why: learner-next's reason, else the gap, else the state alone", () => {
    const c = concept("Loops", "review", 22);
    expect(focusReason(c, planned({ reason: "misconception" }))).toBe("Struggling · 22%. The same mistake on it keeps coming back.");
    expect(focusReason(c, planned({ reason: "due" }))).toBe("Struggling · 22%. A review now keeps it from fading.");
    expect(focusReason(c, planned({ reason: "ready" }))).toBe("Struggling · 22%. What it builds on is in place.");
    expect(focusReason(concept("R", "new", 0, "Based on Loops, which isn't proficient yet. You can still start."), null))
      .toBe("Not Started. Based on Loops, which isn't proficient yet.");
    expect(focusReason(c, null)).toBe("Struggling · 22%.");
    // Never "due" (owner's copy rule).
    expect(focusReason(c, planned({ reason: "due" }))).not.toMatch(/\bdue\b/);
  });

  it("the bar's short note joins the state and the reason", () => {
    expect(focusNote(concept("Loops", "review", 22), planned({ reason: "misconception" }))).toBe("Struggling · 22% · the same mistake on it keeps coming back");
    expect(focusNote(concept("Loops", "progress", 55), null)).toBe("Learning · 55%");
  });
});
