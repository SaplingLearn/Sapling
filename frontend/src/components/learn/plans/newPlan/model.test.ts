import { describe, expect, it } from "vitest";
import { CS112, MIDTERM_CONCEPTS, planNodes, planOptions } from "@/lib/plans/__fixtures__/plans";
import {
  draftOf, dueByToday, initialForm, levelLine, moveSessionDay, oneSessionNote, pickColumns, pickConcepts, scopeIds, toggleConcept,
  capNote, overNote, pickMax, sessionHead, sessionTopic, shownDays, stripDays, targetSub, targetTestId, unlinkedNote,
} from "./model";

const MON_DEC_1 = new Date(2025, 11, 1);
const [midterm, ps5, final, course, custom] = planOptions().targets;
const categories = new Map([
  ["c-bigo", "Foundations"], ["c-arrays", "Foundations"], ["c-rec", "Recursion"], ["c-stack", "Recursion"],
  ["c-lists", "Linked structures"], ["c-trees", "Linked structures"],
]);
const concepts = pickConcepts(planNodes(), [], CS112, categories, MON_DEC_1);

describe("New plan's concepts", () => {
  it("are the course's, levelled by the plan screens' measure, in the roadmap's columns", () => {
    expect(concepts.map((c) => c.id).sort()).toEqual(MIDTERM_CONCEPTS.map((c) => c.id).sort());
    const bigo = concepts.find((c) => c.id === "c-bigo")!;
    expect([bigo.level, bigo.st, bigo.m, levelLine(bigo)]).toEqual(["profic", "mastered", 86, "Proficient · 86%"]);
    expect(levelLine(concepts.find((c) => c.id === "c-trees")!)).toBe("Not started");
    expect(levelLine(concepts.find((c) => c.id === "c-lists")!)).toBe("Getting started · 24%");
    const cols = pickColumns(concepts, CS112);
    expect(cols.map((c) => [c.label, c.frac, c.shown.length])).toEqual(
      expect.arrayContaining([["Foundations", "2/2", 2], ["Recursion", "0/2", 2], ["Linked structures", "0/2", 2]]),
    );
  });

  it("leaves out another course's concepts and the course root", () => {
    const nodes = [...planNodes(), { ...planNodes()[0], id: "x", course_id: "other" }, { ...planNodes()[0], id: "root", is_subject_root: true }];
    expect(pickConcepts(nodes, [], CS112, categories, MON_DEC_1).map((c) => c.id)).not.toEqual(expect.arrayContaining(["x", "root"]));
  });

  it("a target picks its linked concepts; the whole course picks all; an exam nothing links to and my own pick none", () => {
    expect(scopeIds(midterm, concepts)).toHaveLength(6);
    expect(scopeIds(ps5, concepts)).toEqual(["c-rec"]);
    expect(scopeIds(final, concepts)).toEqual([]);
    expect(scopeIds(course, concepts)).toHaveLength(6);
    expect(scopeIds(custom, concepts)).toEqual([]);
  });

  it("a target covering more than a plan holds picks the ones least ready, in course order, and says so", () => {
    // c-bigo and c-arrays are Proficient: a cap of 4 keeps the four that are not.
    const ids = concepts.map((c) => c.id);
    const notReady = ids.filter((id) => concepts.find((c) => c.id === id)!.level !== "profic");
    expect(scopeIds(course, concepts, 4)).toEqual(notReady);
    // Room left over goes to the Proficient ones, still in course order.
    expect(scopeIds(course, concepts, 5)).toHaveLength(5);
    expect(scopeIds(course, concepts, 5).filter((id) => !notReady.includes(id))).toHaveLength(1);
    expect(scopeIds(course, concepts, 6)).toEqual(scopeIds(course, concepts));
    expect(capNote(course, concepts, 4, "CS 112")).toBe(
      "CS 112 has 6 concepts. A plan holds up to 4, so this one starts with the 4 you're least ready on. Swap any, or make another plan for the rest.");
    expect(capNote(midterm, concepts, 4)).toMatch(/^Midterm.* covers 6 concepts\./);
    expect(capNote(course, concepts, 6)).toBeNull();
    expect(capNote(custom, concepts, 1)).toBeNull();
  });

  it("says when more are picked than a plan holds", () => {
    expect(overNote(40, 40)).toBeNull();
    expect(overNote(41, 40)).toBe("A plan holds up to 40 concepts. Drop 1 concept to make it.");
    expect(overNote(63, 40)).toBe("A plan holds up to 40 concepts. Drop 23 concepts to make it.");
  });

  it("says so for an exam or assignment the syllabus links nothing to, and for no other", () => {
    expect(unlinkedNote(final, concepts)).toBe("Your syllabus doesn't list topics for Final exam yet. Pick the concepts it covers.");
    expect(unlinkedNote({ ...ps5, concept_ids: ["c-gone"] }, concepts)).toBe("Your syllabus doesn't list topics for Problem set 5 yet. Pick the concepts it covers.");
    for (const t of [midterm, ps5, course, custom]) expect(unlinkedNote(t, concepts)).toBeNull();
    expect(unlinkedNote(final, [])).toBeNull();  // no concepts at all: the step says that instead
  });
});

describe("a target due today", () => {
  it("leaves only today: one session, said in place of the count", () => {
    expect(dueByToday({ date: "2025-12-01" }, MON_DEC_1)).toBe(true);
    expect(dueByToday({ date: "2025-11-30" }, MON_DEC_1)).toBe(true);
    expect(dueByToday({ date: "2025-12-02" }, MON_DEC_1)).toBe(false);
    expect(dueByToday({ date: null }, MON_DEC_1)).toBe(false);
    // the student's own day: late on Dec 1 is still Dec 1 wherever they are
    expect(dueByToday({ date: "2025-12-02" }, new Date(2025, 11, 1, 23, 59))).toBe(false);
    expect(oneSessionNote({ ...ps5, date: "2025-12-01" }, MON_DEC_1)).toBe("Problem set 5 is due today, so this plan is one session, today.");
    expect(oneSessionNote(ps5, MON_DEC_1)).toBeNull();
  });
});

describe("New plan's targets", () => {
  it("say what they are, never a countdown", () => {
    expect(targetSub(midterm)).toBe("Exam · Wed Dec 10");
    expect(targetSub(ps5)).toBe("Assignment · Fri Dec 12");
    expect(targetSub(course)).toBe("Everything, in order");
    expect(targetSub(custom)).toBe("Choose the concepts");
    expect(targetTestId(midterm)).toBe("new-plan-target-exam-exam-mid1");
    expect(targetTestId(course)).toBe("new-plan-target-course");
  });
});

describe("New plan's draft", () => {
  it("is pre-filled from the options and carries the student's days only when there is one per session", () => {
    const form = initialForm(planOptions());
    expect(form).toMatchObject({ targetIndex: 0, picked: null, count: 4, checkIn: true, practice: true, dates: [] });
    const limits = planOptions();
    expect(draftOf(CS112, midterm, form, ["c-bigo"], limits, "  hi  ")).toEqual({
      course_id: CS112, target: { kind: "exam", ref_id: "exam-mid1" }, concept_ids: ["c-bigo"], excluded_ids: [], session_count: 4,
      dates: [], check_in: true, practice_exam: true, note: "hi",
    });
    expect(form).not.toHaveProperty("minutes");
    // a dropped concept rides the draft, never one picked again, at most the options' concepts_max (the latest)
    expect(draftOf(CS112, midterm, { ...form, excluded: ["c-stack", "c-bigo"] }, ["c-bigo"], limits)!.excluded_ids).toEqual(["c-stack"]);
    const many = Array.from({ length: 45 }, (_, i) => `x${i}`);
    expect(draftOf(CS112, midterm, { ...form, excluded: many }, ["c-bigo"], limits)!.excluded_ids).toEqual(many.slice(5));
    expect(draftOf(CS112, midterm, { ...form, excluded: many }, ["c-bigo"], { ...limits, concepts_max: 3 })!.excluded_ids).toEqual(many.slice(42));
    expect(draftOf(CS112, midterm, { ...form, dates: ["2025-12-01"] }, ["c-bigo"], limits)!.dates).toEqual([]);
    expect(draftOf(CS112, custom, form, [], limits)).toBeNull();
    // the note is cut at the options' note_max
    expect(draftOf(CS112, midterm, form, ["c-bigo"], { ...limits, note_max: 3 }, "abcdef")!.note).toBe("abc");
  });

  it("holds a pick to the backend's bounds, off the options: no draft past them", () => {
    const limits = planOptions({ concepts_max: 3, custom_concepts_max: 2 });
    const form = initialForm(limits);
    expect([pickMax(midterm, limits), pickMax(custom, limits)]).toEqual([3, 2]);
    expect(draftOf(CS112, midterm, form, ["a", "b", "c"], limits)).not.toBeNull();
    expect(draftOf(CS112, midterm, form, ["a", "b", "c", "d"], limits)).toBeNull();
    expect(draftOf(CS112, custom, form, ["a", "b", "c"], limits)).toBeNull();
  });

  it("a tap drops a selected concept and excludes it; on an unselected one it picks it and forgets the drop", () => {
    expect(toggleConcept({ excluded: [] }, ["c-rec", "c-stack"], true, "c-stack")).toEqual({ picked: ["c-rec"], excluded: ["c-stack"] });
    // a prerequisite the plan added (selected, not picked)
    expect(toggleConcept({ excluded: [] }, ["c-rec"], true, "c-stack")).toEqual({ picked: ["c-rec"], excluded: ["c-stack"] });
    expect(toggleConcept({ excluded: ["c-stack"] }, ["c-rec"], false, "c-stack")).toEqual({ picked: ["c-rec", "c-stack"], excluded: [] });
  });

  it("clamps a default index past the list", () => {
    expect(initialForm(planOptions({ default_index: 9 })).targetIndex).toBe(4);
  });

  it("a start elsewhere picks for the student: an exam by its id, a concept as My own pick", () => {
    expect(initialForm(planOptions(), { target: "exam-final" })).toMatchObject({ targetIndex: 2, picked: null });
    expect(initialForm(planOptions(), { concept: "c-rec" })).toMatchObject({ targetIndex: 4, picked: ["c-rec"] });
    expect(initialForm(planOptions(), { target: "gone" }).targetIndex).toBe(0); // not offered: the default
  });
});

describe("New plan's days", () => {
  it("run from today to the target's day; with no day, ten days", () => {
    const strip = stripDays(MON_DEC_1, "2025-12-10");
    expect([strip.days.length, strip.days[0], strip.examDay, strip.free.length]).toEqual([10, "2025-12-01", "2025-12-10", 9]);
    expect(stripDays(MON_DEC_1, null)).toMatchObject({ examDay: null, free: expect.arrayContaining(["2025-12-10"]) });
    expect(stripDays(MON_DEC_1, "2025-11-20").days).toHaveLength(10);
    expect(stripDays(MON_DEC_1, "2026-03-01")).toMatchObject({ examDay: null });
  });

  it("show the student's days, else the preview's for this many sessions, else none (never a guess)", () => {
    const preview = ["2025-12-01", "2025-12-03", "2025-12-05", "2025-12-08"];
    expect(shownDays({ dates: [], count: 4 }, preview)).toEqual(preview);
    expect(shownDays({ dates: [], count: 3 }, preview)).toEqual([]);
    expect(shownDays({ dates: [], count: 4 }, [])).toEqual([]);
    expect(shownDays({ dates: ["2025-12-02", "2025-12-04", "2025-12-06"], count: 3 }, preview)).toEqual(["2025-12-02", "2025-12-04", "2025-12-06"]);
  });

  it("run on to the plan's last session when it is past the strip's span", () => {
    // six sessions every other day with no target: day 10 is past the ten-day span
    const every = Array.from({ length: 6 }, (_, i) => `2025-12-${String(1 + 2 * i).padStart(2, "0")}`);
    const open = stripDays(MON_DEC_1, null, every);
    expect([open.days.length, open.days.at(-1)]).toEqual([11, "2025-12-11"]);
    expect(every.every((d) => open.free.includes(d))).toBe(true);
    // a target a month out: the strip runs to its last session, the target still left off
    const far = stripDays(MON_DEC_1, "2026-01-01", ["2025-12-01", "2025-12-31"]);
    expect([far.days.length, far.examDay]).toEqual([31, null]);
  });

  it("move the held session, else the nearest", () => {
    const shown = ["2025-12-01", "2025-12-03", "2025-12-05", "2025-12-08"];
    expect(moveSessionDay(shown, "2025-12-09", null)).toEqual(["2025-12-01", "2025-12-03", "2025-12-05", "2025-12-09"]);
    expect(moveSessionDay(shown, "2025-12-04", null)).toEqual(["2025-12-01", "2025-12-04", "2025-12-05", "2025-12-08"]);
    expect(moveSessionDay(shown, "2025-12-09", "2025-12-01")).toEqual(["2025-12-03", "2025-12-05", "2025-12-08", "2025-12-09"]);
    expect(moveSessionDay(shown, "2025-12-03", null)).toEqual(shown);
  });
});

describe("\"Your plan\"'s words", () => {
  it("names each session as the board does", () => {
    // no length: nothing in a session times it
    const s = { index: 1, date: "2025-12-01", check_in: true, kind: "learn" as const, concept_ids: ["c-bigo"] };
    expect(sessionHead(s, MON_DEC_1)).toBe("Today · check-in first");
    expect(sessionHead({ ...s, index: 2, date: "2025-12-03", check_in: false }, MON_DEC_1)).toBe("Session 2");
    expect(sessionHead({ ...s, index: 4, date: null, check_in: false, kind: "practice_exam" }, MON_DEC_1)).toBe("Session 4 · practice exam");
    const name = (id: string) => MIDTERM_CONCEPTS.find((c) => c.id === id)!.name;
    expect(sessionTopic({ kind: "learn", concept_ids: ["c-rec", "c-stack"] }, name)).toBe("Recursion, The call stack");
    expect(sessionTopic({ kind: "practice_exam", concept_ids: ["c-trees"] }, name)).toBe("Trees, then mixed questions");
    expect(sessionTopic({ kind: "practice_exam", concept_ids: [] }, name)).toBe("Mixed questions");
    // a concept the graph has no name for is left out, never shown by its id
    const known = (id: string) => (id === "c-rec" ? "Recursion" : "");
    expect(sessionTopic({ kind: "learn", concept_ids: ["c-rec", "c-gone"] }, known)).toBe("Recursion");
  });
});
