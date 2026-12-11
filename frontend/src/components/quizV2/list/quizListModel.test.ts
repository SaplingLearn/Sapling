import { expect, it } from "vitest";

import type { QuizV2HistoryRow } from "@/lib/quizV2/types";

import { TILES } from "../launcher/fixtures";
import {
  changeLabel,
  examSubjectKey,
  masteryChange,
  pastRow,
  planSentence,
  planTitle,
  scoreBars,
  scoresFootnote,
  scoresNote,
  sortRows,
  takenMeta,
} from "./quizListModel";

const now = new Date(2026, 11, 8, 15);
const row = (id: string, day: number | null, correct: number | null, over: Partial<QuizV2HistoryRow> = {}): QuizV2HistoryRow => ({
  id,
  course_id: "c1",
  completed_at: day === null ? null : new Date(2026, 10, day, 9).toISOString(),
  questions: 4,
  answered: correct === null ? null : 4,
  correct,
  concepts: [],
  ...over,
});

it("titles the plan by what it is on", () => {
  expect(planTitle({ kind: "course" }, "CS 111", [])).toBe("Practice CS 111");
  expect(planTitle({ kind: "exam", exam: "Midterm 1" }, "CS 111", [])).toBe("Practice for Midterm 1");
  expect(planTitle({ kind: "linked" }, "CS 111", [{ name: "Recursion" }])).toBe("Practice Recursion");
  expect(planTitle({ kind: "course" }, "", [])).toBe("Practice your concepts");
});

it("says what the plan is in one sentence", () => {
  const plan = { questions: 12, style: "Best for next exam", minutes: 14 };
  expect(planSentence({ ...plan, subject: { kind: "course" }, concepts: TILES })).toBe(
    "4 concepts that need the most work, 12 questions, best for next exam, about 14 min.",
  );
  expect(planSentence({ ...plan, subject: { kind: "linked" }, concepts: TILES.slice(0, 1) })).toMatch(
    /^The concept you picked, /,
  );
  expect(planSentence({ ...plan, subject: { kind: "exam", exam: "Final" }, concepts: TILES.slice(2) })).toMatch(
    /^2 concepts on Final, /,
  );
});

it("charts the newest scored quizzes, oldest first, and leaves out what kept no score", () => {
  const history = [row("a", 30, 1), row("b", 26, null), row("c", null, 4), row("d", 20, 2), row("e", 10, 3), row("f", 2, 4)];
  const bars = scoreBars(history, now);
  expect(bars.map((b) => [b.key, b.display, b.label])).toEqual([
    ["e", "75%", "Nov 10"],
    ["d", "50%", "Nov 20"],
    ["a", "25%", "Nov 30"],
  ]);
  expect(scoresNote(bars.length)).toBe("Last 3 quizzes");
  expect(scoresNote(1)).toBe("Last quiz");
  expect(scoresFootnote(bars)).toBe("Average 50% · down over your last three");
  expect(scoresFootnote(bars.slice().reverse())).toBe("Average 50% · up over your last three");
  expect(scoresFootnote(bars.slice(0, 1))).toBe("Average 75% · one quiz so far");
  expect(scoresFootnote([])).toBe("");
});

it("shows a mastery move only when one was recorded, never +0", () => {
  const c = (before: number | null, after: number | null) => ({ concept_id: "n", name: "N", before, after, answered: 1, correct: 1 });
  expect(masteryChange(row("a", 1, 1, { concepts: [c(0.2, 0.3), c(0.5, 0.52)] }))).toBe(6);
  expect(masteryChange(row("a", 1, 1, { concepts: [c(0.5, 0.5)] }))).toBeNull();
  expect(masteryChange(row("a", 1, 1, { concepts: [c(null, null)] }))).toBeNull();
  expect(changeLabel(6)).toBe("+6% mastery");
  expect(changeLabel(-4)).toBe("−4% mastery");
});

it("sorts by time or by score, with what has neither last", () => {
  const rows = [row("a", 10, 1), row("b", 20, 4), row("c", null, null), row("d", 15, 2)].map((r) => pastRow(r, now));
  const ids = (key: Parameters<typeof sortRows>[1]) => sortRows(rows, key).map((r) => r.id);
  expect(ids("recent")).toEqual(["b", "d", "a", "c"]);
  expect(ids("oldest")).toEqual(["a", "d", "b", "c"]);
  expect(ids("best")).toEqual(["b", "d", "a", "c"]);
  expect(ids("worst")).toEqual(["a", "d", "b", "c"]);
});

it("counts the quizzes taken in the header, and says when the read was capped", () => {
  expect(takenMeta("CS 111", 3, 20)).toBe("CS 111 · 3 taken");
  expect(takenMeta("CS 111", 20, 20)).toBe("CS 111 · 20+ taken");
  expect(takenMeta("CS 111", null, 20)).toBe("CS 111");
  expect(takenMeta("", 2, 20)).toBe("2 taken");
});

it("opens the setup on an exam another page selected, by its title, spaces and case aside", () => {
  expect(examSubjectKey(TILES, "Final")).toBe("exam:Final");
  expect(examSubjectKey(TILES, "  midterm   1 ")).toBe("exam:Midterm 1");
  // No such exam on the course's concepts, or none selected: the default.
  expect(examSubjectKey(TILES, "Quiz 7")).toBeNull();
  expect(examSubjectKey(TILES, "")).toBeNull();
  expect(examSubjectKey(TILES, null)).toBeNull();
});
