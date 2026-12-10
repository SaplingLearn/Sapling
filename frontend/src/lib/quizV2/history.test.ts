import { describe, expect, it } from "vitest";

import {
  conceptIn,
  finishedAt,
  historyTitle,
  isOfCourse,
  masteryPoints,
  movedConcepts,
  quizV2SessionHref,
  scorePercent,
} from "./history";
import type { QuizV2HistoryConcept, QuizV2HistoryRow } from "./types";

const concept = (id: string, name: string, over: Partial<QuizV2HistoryConcept> = {}): QuizV2HistoryConcept => ({
  concept_id: id, name, before: 0.42, after: 0.56, answered: 3, correct: 2, ...over,
});
const row = (over: Partial<QuizV2HistoryRow> = {}): QuizV2HistoryRow => ({
  id: "qs_1", course_id: "c1", completed_at: "2026-12-06T10:20:00+00:00",
  questions: 5, answered: 4, correct: 3,
  concepts: [concept("n1", "Meiosis"), concept("n2", "Mitosis", { before: 0.8, after: 0.74, answered: 1, correct: 1 })],
  ...over,
});
/** A session that ended before the snapshot kept its counts. */
const OLD = row({ questions: null, answered: null, correct: null, concepts: [concept("n1", "Meiosis", { answered: null, correct: null })] });
/** One that ended with no snapshot at all. */
const BARE = row({ questions: null, answered: null, correct: null, concepts: [] });

describe("a finished quiz v2 session", () => {
  it("opens at its own URL, which lands on its summary", () => {
    expect(quizV2SessionHref("qs_1")).toBe("/quiz/session/qs_1");
    expect(quizV2SessionHref("a/b c")).toBe("/quiz/session/a%2Fb%20c");
  });

  it("is dated by when it finished; no readable time is no date, not now", () => {
    expect(finishedAt(row())).toBe(Date.parse("2026-12-06T10:20:00+00:00"));
    expect(finishedAt(row({ completed_at: null }))).toBeNaN();
    expect(finishedAt(row({ completed_at: "not a time" }))).toBeNaN();
  });

  it("is titled by its concepts, as the hub's update row titles it", () => {
    expect(historyTitle(row())).toBe("Meiosis · Mitosis");
    expect(historyTitle(row({ concepts: [concept("n1", "Meiosis")] }))).toBe("Meiosis");
    const four = ["Meiosis", "Mitosis", "Cell cycle", "DNA"].map((n, i) => concept(`n${i}`, n));
    expect(historyTitle(row({ concepts: four }))).toBe("Meiosis · Mitosis +2 more");
    // A concept that left the graph has no name to use.
    expect(historyTitle(row({ concepts: [concept("n1", ""), concept("n2", " ")] }))).toBe("Your quiz");
    expect(historyTitle(BARE)).toBe("Your quiz");
  });

  it("scores the main round in whole percent, and nothing when it kept no counts", () => {
    expect(scorePercent(row())).toBe(75);
    expect(scorePercent(row({ answered: 3, correct: 2 }))).toBe(67);
    expect(scorePercent(row({ answered: 4, correct: 0 }))).toBe(0);
    expect(scorePercent(row({ answered: 0, correct: 0 }))).toBeNull();
    expect(scorePercent(OLD)).toBeNull();
    expect(scorePercent(BARE)).toBeNull();
  });

  it("measures a concept's move in whole points, the hub update's arithmetic", () => {
    expect(masteryPoints(concept("n1", "Meiosis"))).toBe(14);
    expect(masteryPoints(concept("n2", "Mitosis", { before: 0.8, after: 0.74 }))).toBe(-6);
    expect(masteryPoints(concept("n3", "DNA", { before: 0, after: 0 }))).toBe(0);
    expect(masteryPoints(concept("n4", "RNA", { before: null, after: null }))).toBeNull();
    expect(masteryPoints(concept("n5", "ATP", { before: 0.4, after: null }))).toBeNull();
  });

  it("lists only the concepts it moved: no change is not +0", () => {
    expect(movedConcepts(row())).toEqual([
      { id: "n1", name: "Meiosis", delta: 14 },
      { id: "n2", name: "Mitosis", delta: -6 },
    ]);
    // Nothing measures mastery: the same value before and after.
    const flat = row({ concepts: [concept("n1", "Meiosis", { before: 0, after: 0 })] });
    expect(movedConcepts(flat)).toEqual([]);
    expect(movedConcepts(row({ concepts: [concept("n1", "Meiosis", { before: null, after: null })] }))).toEqual([]);
    // A move on a concept with no name has nothing to call it by.
    expect(movedConcepts(row({ concepts: [concept("n1", "")] }))).toEqual([]);
    expect(movedConcepts(BARE)).toEqual([]);
  });

  it("finds its record of a concept, and none for one it did not cover", () => {
    expect(conceptIn(row(), "n2")?.name).toBe("Mitosis");
    expect(conceptIn(row(), "n9")).toBeNull();
    expect(conceptIn(BARE, "n1")).toBeNull();
  });

  it("belongs to the course it was made for, or to one of whose concepts it is on", () => {
    expect(isOfCourse(row(), "c1", new Set())).toBe(true);
    expect(isOfCourse(row({ course_id: null }), "c1", new Set(["n2"]))).toBe(true);
    expect(isOfCourse(row({ course_id: "c2" }), "c1", new Set(["x"]))).toBe(false);
    expect(isOfCourse(row({ course_id: null, concepts: [] }), "", new Set())).toBe(false);
  });
});

describe("historyTitle with the session's own title", () => {
  it("uses the title the model wrote, over the concepts", () => {
    expect(
      historyTitle({ title: "Midterm 2: recursion", concepts: [{ name: "Recursion" }] }),
    ).toBe("Midterm 2: recursion");
  });

  it("names the concepts when the title is missing or blank", () => {
    expect(historyTitle({ title: null, concepts: [{ name: "Recursion" }] })).toBe("Recursion");
    expect(historyTitle({ title: "  ", concepts: [{ name: "Recursion" }] })).toBe("Recursion");
  });
});
