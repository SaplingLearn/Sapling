import { describe, expect, it } from "vitest";

import { EXAM, HOMEWORK, SUMMARIES, typeName } from "./fixtures";
import {
  examScores,
  hasPoints,
  KIND_OPTIONS,
  libraryRows,
  rowNumber,
  rowText,
  sliceLabel,
  sliceWeight,
  STAGE_STEP,
  topicShares,
  trendLine,
  typeColors,
  typeSlices,
  whenLabel,
} from "./model";

describe("the steps", () => {
  it("lights the step each frame belongs to, as the prototype does", () => {
    expect(STAGE_STEP).toEqual({ upload: 0, reading: 0, review: 1, settings: 2, library: 3 });
  });

  it("offers the three kinds the server stores, in the prototype's words", () => {
    expect(KIND_OPTIONS.map((o) => o.title)).toEqual(["Past exam", "Homework", "Study guide"]);
  });
});

describe("types", () => {
  it("counts only the ticked questions", () => {
    const slices = typeSlices(EXAM.questions, ["ss_exam_1"], typeName);
    expect(slices.map((s) => [s.key, s.count, s.points])).toEqual([["mc", 2, 6]]);
  });

  it("keeps a type's colour the same whatever is unticked", () => {
    const colors = typeColors(EXAM.questions);
    const all = typeSlices(EXAM.questions, [], typeName, colors);
    const some = typeSlices(EXAM.questions, ["ss_exam_0", "ss_exam_2"], typeName, colors);
    expect(some[0].color).toBe(all.find((s) => s.key === "calc")?.color);
    expect(colors.mc).not.toBe(colors.calc);
  });

  it("weighs by points on a paper that has them, and says so", () => {
    const [mc] = typeSlices(EXAM.questions, [], typeName);
    expect(sliceLabel(mc, true)).toBe("2 · 6 pts");
    expect(sliceWeight(mc, true)).toBe(6);
    expect(sliceLabel(mc, false)).toBe("2");
    expect(sliceWeight(mc, false)).toBe(2);
    expect(hasPoints(EXAM.questions)).toBe(true);
    expect(hasPoints(HOMEWORK.questions)).toBe(false);
  });
});

describe("topics", () => {
  it("shares them out by points, biggest first", () => {
    expect(topicShares(EXAM.questions, ["ss_exam_2"], true)).toEqual([
      { name: "Osmosis", share: "60%" },
      { name: "Meiosis", share: "40%" },
    ]);
  });

  it("shares them by count when there are no points", () => {
    expect(topicShares(HOMEWORK.questions, [], false).map((t) => t.share)).toEqual(["50%", "50%"]);
  });

  it("names a topic by skill when the concept is missing", () => {
    const [topic] = topicShares([{ ...EXAM.questions[0], concept: null }], [], false);
    expect(topic.name).toBe("identify the stage");
  });
});

describe("rows", () => {
  it("numbers an exam Q and a homework set P", () => {
    expect(rowNumber("exam", EXAM.questions[1])).toBe("Q2");
    expect(rowNumber("homework", HOMEWORK.questions[0])).toBe("P1");
  });

  it("describes a row by its summary, then its skill, then its type", () => {
    expect(rowText(EXAM.questions[0], typeName)).toContain("equator");
    expect(rowText({ ...EXAM.questions[0], stem_summary: null }, typeName)).toBe("identify the stage");
    expect(rowText({ ...EXAM.questions[0], stem_summary: null, skill: null }, typeName)).toBe(
      "Multiple choice",
    );
  });
});

describe("the library rows", () => {
  const now = new Date("2026-11-28T15:00:00Z");
  const rows = libraryRows(SUMMARIES, now);

  it("lists every session oldest first and numbers them per kind", () => {
    expect(rows.map((r) => r.name)).toEqual([
      "Practice exam 1",
      "Practice exam 2",
      "Homework practice 1",
      "Practice exam 3",
    ]);
  });

  it("scores a finished session as a percentage", () => {
    expect([rows[0].score, rows[0].scoreSub]).toEqual(["72%", "score"]);
    expect([rows[1].score, rows[1].scoreSub]).toEqual(["81%", "score"]);
  });

  it("shows how far a started session got", () => {
    expect([rows[2].score, rows[2].scoreSub]).toEqual(["5/8", "so far"]);
  });

  it("says a session nobody opened has not started", () => {
    expect([rows[3].score, rows[3].scoreSub, rows[3].done]).toEqual(["", "not started", false]);
  });

  it("cites the file it is a twin of, with its size and day", () => {
    expect(rows[2].meta).toBe("Twin of Homework 4 · 8 questions · Today");
    expect(rows[0].meta).toBe("Twin of Midterm 1 · 18 questions · Nov 24");
  });

  it("charts finished exams only, and reads the trend off them", () => {
    const bars = examScores(rows);
    expect(bars).toEqual([
      { n: "1", pct: 72 },
      { n: "2", pct: 81 },
    ]);
    expect(trendLine(bars)).toBe("Up 9 points since your first try");
  });

  it("has no trend before a second finished exam, and words a fall and a tie", () => {
    expect(trendLine([{ n: "1", pct: 72 }])).toBeNull();
    expect(trendLine([{ n: "1", pct: 80 }, { n: "2", pct: 70 }])).toBe(
      "Down 10 points since your first try",
    );
    expect(trendLine([{ n: "1", pct: 80 }, { n: "2", pct: 80 }])).toBe("Level with your first try");
  });
});

it("words a date, and says nothing for a bad one", () => {
  expect(whenLabel(undefined)).toBe("");
  expect(whenLabel("not a date")).toBe("");
});
