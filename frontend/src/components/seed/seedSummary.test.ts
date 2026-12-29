import { describe, expect, it } from "vitest";
import {
  contentChips, contentsSentence, countParts, groupCounts, itemTotal, items, summaryParts, summarySize,
} from "./seedSummary";

// The reviewer's account (and a wipe that removed exactly it).
const HOLDINGS = {
  enrollments: 2, assignments: 31, graph_nodes: 148, notes: 12, documents: 6, flashcards: 96,
  quiz_attempts: 9, sessions: 4, study_guides: 2, xp_events: 40, user_achievements: 3,
};

describe("one count vocabulary", () => {
  it("counts the named areas as items, never the bookkeeping", () => {
    expect(itemTotal(HOLDINGS)).toBe(310);
    expect(items(itemTotal(HOLDINGS))).toBe("310 items");
    expect(items(1)).toBe("1 item");
    expect(items(1250)).toBe("1,250 items");
  });

  it("gives a review's summary and a run's wiped counts the same total and words", () => {
    const summary = { exists: true, empty: false, courses: [], counts: HOLDINGS, total_xp: 1250 };
    // The review says "Delete 310 items"; the result, over the wiped table, "Replaced 310 items".
    expect(summarySize(summary)).toBe(items(itemTotal(HOLDINGS)));
    expect(countParts(HOLDINGS)).toEqual(summaryParts(summary).slice(0, -1));
  });

  it("words each table and lists the areas in order", () => {
    expect(countParts(HOLDINGS)).toEqual([
      "2 courses", "148 concepts", "6 documents", "12 notes", "31 assignments", "96 flashcards",
      "9 quizzes", "2 study guides", "4 tutor chats",
    ]);
  });

  it("groups tables into areas, merges same-word tables, and puts the rest in Other", () => {
    const areas = groupCounts({
      enrollments: 4, courses: 2, documents: 8, notes: 16, quiz_attempts: 6, quiz_v2_sessions: 3,
      flashcards: 120, flashcard_sets: 4, gradebook_categories: 1, learner_state: 30, xp_events: 30,
    });
    expect(areas.map((a) => [a.key, a.total, a.parts])).toEqual([
      ["courses", 4, ["4 courses"]],
      ["materials", 24, ["8 documents", "16 notes"]],
      ["coursework", 1, ["1 grade category"]],
      ["flashcards", 124, ["120 flashcards", "4 flashcard sets"]],
      ["quizzes", 9, ["9 quizzes"]],
      ["other", 62, ["2 catalog courses", "30 XP entries", "30 other records"]],
    ]);
  });

  it("drops zeros and ignores junk", () => {
    expect(groupCounts({ notes: 0, flashcards: Number.NaN })).toEqual([]);
    expect(groupCounts(undefined)).toEqual([]);
    expect(itemTotal({ notes: -3 })).toBe(0);
  });

  it("sizes an XP-only account by its XP, and an empty one not at all", () => {
    const base = { exists: true, empty: false, courses: [] };
    expect(summarySize({ ...base, counts: { xp_events: 3 }, total_xp: 1250 })).toBe("1,250 XP");
    expect(summarySize({ ...base, counts: {}, total_xp: 0, empty: true })).toBeNull();
    expect(summaryParts({ ...base, counts: { enrollments: 1 }, total_xp: 10 })).toEqual(["1 course", "10 XP"]);
  });
});

describe("contents", () => {
  const SOURCE = {
    courses: [{ code: "CAS BI 107", name: "Biology 1" }, { code: "CAS CH 101", name: "Chemistry" }],
    contents: { concepts: 64, documents: 10, assignments: 30, flashcards: 80, flashcard_sets: 4, quizzes: 12, study_guides: 1, tutor_sessions: 6, upcoming: 3 },
  };

  it("reads as chips in the same words as a result", () => {
    expect(contentChips(SOURCE).map((c) => c.text)).toEqual([
      "2 courses", "64 concepts", "10 documents", "30 assignments", "80 flashcards", "4 flashcard sets",
      "12 quizzes", "1 study guide", "6 tutor chats", "3 due in the next 2 weeks",
    ]);
  });

  it("falls back to the course count for an older backend with no contents", () => {
    expect(contentsSentence({ courses: SOURCE.courses })).toBe("2 courses");
    expect(contentChips({ courses: [] })).toEqual([]);
  });
});
