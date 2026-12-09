import { expect, it } from "vitest";

import { CONFIG, DOCUMENTS, PLAIN_TILES, TILES } from "./fixtures";
import {
  UNSHELVED,
  defaultLength,
  defaultPreset,
  examsIn,
  filesOf,
  homeHref,
  kindOf,
  lengthChips,
  masterySummary,
  minutesFor,
  namesLine,
  newSessionHref,
  offeredPresets,
  pastSessionHref,
  resumeLine,
  searched,
  shelves,
  subjectConcepts,
  subjectOptions,
  whenLabel,
  wholeCourseConcepts,
  withFile,
} from "./launcherModel";
import type { Document } from "@/lib/types";

it("shelves concepts by unit, with the unshelved last", () => {
  const mixed = [...TILES, { ...TILES[0], concept_id: "n5", name: "Sorting", unit: "" }];
  const found = shelves(mixed);
  expect(found.map((s) => s.name)).toEqual(["Unit 2", "Unit 1", UNSHELVED]);
  expect(found[0].tiles.map((t) => t.concept_id)).toEqual(["n4", "n3"]);
});

it("lists each exam once, in the order the concepts name them", () => {
  expect(examsIn(TILES)).toEqual(["Midterm 1", "Final"]);
  expect(examsIn(PLAIN_TILES)).toEqual([]);
});

it("searches names and units, ignoring case", () => {
  expect(searched(TILES, "  LOOP ").map((t) => t.concept_id)).toEqual(["n2"]);
  expect(searched(TILES, "unit 1").map((t) => t.concept_id)).toEqual(["n1", "n2"]);
  expect(searched(TILES, "")).toEqual(TILES);
});

it("names two concepts and counts the rest", () => {
  expect(namesLine(["A"])).toBe("A");
  expect(namesLine(["A", "B"])).toBe("A, B");
  expect(namesLine(["A", "B", "C", "D"])).toBe("A, B and 2 more");
});

it("offers a link's concepts first, and leaves out ones the student does not have", () => {
  const options = subjectOptions(TILES, ["n2", "gone"], true);
  expect(options.map((o) => o.key)).toEqual(["linked", "course", "exam:Midterm 1", "exam:Final"]);
  expect(options[0]).toMatchObject({ label: "Loops", sub: "1 concept" });
  expect(options[3].sub).toBe("2 concepts");
  // No course: there is no "whole course" to speak of.
  expect(subjectOptions(TILES, [], false)[0].label).toBe("All my courses");
  expect(subjectConcepts({ kind: "linked" }, TILES, ["n2", "gone"], 12)).toEqual(["n2"]);
});

it("picks the neediest concepts for a whole course, never more than the questions", () => {
  expect(wholeCourseConcepts(TILES, 12)).toEqual(["n4", "n1", "n2", "n3"]);
  expect(wholeCourseConcepts(TILES, 2)).toEqual(["n4", "n1"]);
  // Sorted here too, whatever order the tiles came in.
  expect(wholeCourseConcepts(TILES.slice().reverse(), 2)).toEqual(["n4", "n1"]);
  expect(subjectConcepts({ kind: "exam", exam: "Final" }, TILES, [], 1)).toEqual(["n2", "n3"]);
});

it("falls back when the config names no defaults", () => {
  const bare = { ...CONFIG, defaults: undefined };
  expect(defaultLength(bare)).toBe("standard");
  expect(defaultPreset(bare, TILES)).toBe("ai_next_exam");
  expect(defaultPreset(bare, PLAIN_TILES)).toBe("exam_style");
  expect(defaultLength({ ...bare, lengths: [{ key: "quick", name: "Quick", items: 5 }] })).toBe("quick");
  expect(offeredPresets(CONFIG, TILES).map((p) => p.key)).toEqual(["ai_next_exam", "learn"]);
});

it("reads a course's files and the concepts each covers", () => {
  const files = filesOf(DOCUMENTS as unknown as Document[], "c1", TILES);
  expect(files.map((f) => f.id)).toEqual(["d1", "d2", "d3"]);
  expect(files[0]).toMatchObject({ name: "Lecture 3.pdf", category: "Lecture notes", conceptIds: ["n1", "n2"], kind: "exam" });
  expect(files[1].kind).toBe("homework");
  // Every course's files when the page is on none.
  expect(filesOf(DOCUMENTS as unknown as Document[], null, TILES)).toHaveLength(4);
  // A concept the course does not have is not one a file can tick.
  expect(filesOf(DOCUMENTS as unknown as Document[], "c1", TILES.slice(0, 1))[0].conceptIds).toEqual([]);
  expect(kindOf("study_guide")).toBe("study_guide");
});

it("unticks a file's concepts, except those another ticked file covers", () => {
  const [d1, d2] = filesOf(DOCUMENTS as unknown as Document[], "c1", TILES);
  expect(withFile(["n4"], d1, true, [])).toEqual(["n4", "n1", "n2"]);
  expect(withFile(["n4", "n1", "n2", "n3"], d1, false, [d2])).toEqual(["n4", "n2", "n3"]);
  expect(withFile(["n1", "n2"], d1, false, [])).toEqual([]);
});

it("dates a quiz as Today or by its day", () => {
  const now = new Date(2026, 11, 8, 15);
  expect(whenLabel(new Date(2026, 11, 8, 9).toISOString(), now)).toBe("Today");
  expect(whenLabel(new Date(2026, 10, 24, 9).toISOString(), now)).toBe("Nov 24");
  expect(whenLabel(null, now)).toBe("");
  expect(whenLabel("not a date", now)).toBe("");
});

it("has no resume line without an unfinished quiz", () => {
  expect(resumeLine(null)).toBeNull();
  expect(resumeLine({ session: null })).toBeNull();
});

it("builds the home's address and the session's from it", () => {
  const from = new URLSearchParams("concept=n1&start=1&from=hub&return=%2Fstudy&course=c9");
  expect(homeHref(from, "c1")).toBe("/quiz?course=c1&from=hub&return=%2Fstudy");
  expect(homeHref(null, null)).toBe("/quiz");
  // A quiz keeps where the student came from, and nothing else of the link.
  expect(newSessionHref("qs 1", from, "c1")).toBe(
    "/quiz/session/qs%201?from=hub&return=%2Fstudy&course=c1",
  );
  // With no way back named, it comes back to the quiz home.
  expect(newSessionHref("qs_1", new URLSearchParams(), null)).toBe(
    "/quiz/session/qs_1?from=builder&return=%2Fquiz",
  );
  expect(pastSessionHref("qs_1", "/quiz?course=c1")).toBe(
    "/quiz/session/qs_1?from=builder&return=%2Fquiz%3Fcourse%3Dc1",
  );
});

it("estimates a quiz's minutes from its mix's recommended times", () => {
  // Best for next exam: 45 s and 90 s, so 67.5 s a question; 12 of them.
  expect(minutesFor(CONFIG, "ai_next_exam", "standard")).toBe(14);
  expect(minutesFor(CONFIG, "exam_style", "quick")).toBe(4);
  expect(lengthChips(CONFIG).map((l) => l.label)).toEqual(["5", "12", "20"]);
});

it("sums up mastery: the average, then what needs attention", () => {
  const weak = TILES.map((t) => (t.concept_id === "n1" ? { ...t, misconception: true } : t));
  const all = new Set(TILES.map((t) => t.concept_id));
  expect(masterySummary(weak, all, new Set(["n2"]))).toEqual({ percent: 38, line: "1 weak point · 1 due" });
  // Nothing flagged: name the concept furthest behind.
  expect(masterySummary(TILES, new Set(["n2", "n3"]), new Set())).toEqual({
    percent: 65,
    line: "Loops is furthest behind",
  });
  expect(masterySummary(TILES, new Set(), new Set())).toBeNull();
});
