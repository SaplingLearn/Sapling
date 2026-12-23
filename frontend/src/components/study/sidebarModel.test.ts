import { describe, expect, it } from "vitest";
import { rowDate, sidebarGroups } from "./sidebarModel";
import type { Assessment, Concept, Status } from "./studyModel";

const TODAY = new Date(2026, 10, 8, 12);
const iso = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
const concept = (id: string, st: Status, m: number): Concept => ({
  id, name: id, st, m, lastStudied: null, pre: [], post: [], step: 0, group: "Foundations", gap: "", weekDelta: 0,
});
const item = (id: string, type: Assessment["type"], day: number): Assessment =>
  ({ id, type, rawType: type.toLowerCase(), title: id, iso: iso(day) });

const TOPICS = [concept("var", "mastered", 96), concept("loop", "progress", 60), concept("rec", "review", 30), concept("arr", "new", 0)];
const LIST = [item("old-hw", "Homework", 2), item("exam-1", "Exam", 3), item("lab", "Homework", 10), item("exam-2", "Exam", 18), item("quiz-3", "Quiz", 20)];
const groups = (over: Partial<Parameters<typeof sidebarGroups>[0]> = {}) =>
  sidebarGroups({ list: LIST, topics: TOPICS, links: {}, linksReady: true, today: TODAY, ...over });

describe("rowDate", () => {
  it("is the date, with how soon once it is ahead and within the week", () => {
    expect(rowDate(iso(18), TODAY)).toBe("Wed, Nov 18");
    expect(rowDate(iso(15), TODAY)).toBe("Sun, Nov 15 · in 7 days");
    expect(rowDate(iso(9), TODAY)).toBe("Mon, Nov 9 · Tomorrow");
    expect(rowDate(iso(8), TODAY)).toBe("Sun, Nov 8 · Today");
    // A date behind is a date only, and one in another year says the year.
    expect(rowDate(iso(3), TODAY)).toBe("Tue, Nov 3");
    expect(rowDate("2027-01-04", TODAY)).toBe("Mon, Jan 4, 2027");
  });
});

describe("sidebarGroups", () => {
  it("puts exams and quizzes in one group, and the homework still ahead in the other", () => {
    const { exams, homework } = groups();
    expect(exams.map(r => r.id)).toEqual(["exam-1", "exam-2", "quiz-3"]); // a past exam stays, as its tab did
    expect(homework.map(r => r.id)).toEqual(["lab"]); // past homework is dropped
  });

  it("only an exam or a quiz can be selected: the page cannot be scoped to homework", () => {
    const { exams, homework } = groups();
    expect(exams.every(r => r.selectable)).toBe(true);
    expect(homework.map(r => [r.id, r.selectable])).toEqual([["lab", false]]);
  });

  it("a row's figure is how many of the concepts linked to it are ready, and none when nothing is", () => {
    const { exams } = groups({ links: { "exam-2": ["var", "loop", "rec"], "quiz-3": ["nowhere"] } });
    expect(exams.find(r => r.id === "exam-2")!.count).toEqual({ ready: 1, total: 3 });
    expect(exams.find(r => r.id === "exam-1")!.count).toBeNull();
    // Linked only to a concept that is not this course's: still nothing to measure.
    expect(exams.find(r => r.id === "quiz-3")!.count).toBeNull();
  });

  it("shows no row figure until the links are the selected course's", () => {
    const { exams } = groups({ links: { "exam-2": ["loop", "rec"] }, linksReady: false });
    expect(exams.map(r => r.count)).toEqual([null, null, null]);
  });

  it("All concepts is the course's count and how many are ready, with no figure for a course with no concepts", () => {
    expect(groups().all).toEqual({ concepts: 4, count: { ready: 1, total: 4 } });
    expect(groups({ topics: [] }).all).toEqual({ concepts: 0, count: null });
  });
});
