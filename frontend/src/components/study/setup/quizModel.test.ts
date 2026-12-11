import { describe, expect, it } from "vitest";

import { CONFIG, TILES } from "../../quizV2/launcher/fixtures";
import { NO_CONCEPTS } from "../../quizV2/list/useQuizPlan";
import {
  copySummary,
  followSub,
  footerSummary,
  normalizeQuiz,
  ownSub,
  quizBody,
  quizSummary,
  quizDefaults,
  resolveQuiz,
  startsFrom,
  stylePresets,
  type QuizSettings,
} from "./quizModel";

const exam = { id: "a1", title: "Midterm 1" };
const ctx = { exam, scopeConceptIds: ["n2", "n1"] };
const noExam = { exam: null, scopeConceptIds: [] };
const base = (over: Partial<QuizSettings> = {}): QuizSettings => ({ ...quizDefaults(ctx), ...over });

describe("quiz settings", () => {
  it("defaults to the hub's exam, or the whole course, and the config's own length and style", () => {
    expect(quizDefaults(ctx)).toEqual({ subject: { kind: "exam", id: "a1", title: "Midterm 1" }, length: null, preset: null, types: [] });
    expect(quizDefaults(noExam).subject).toEqual({ kind: "course" });
  });

  it("normalizes: junk is null, the hub's exam follows the hub, a hand pick keeps its concepts", () => {
    expect(normalizeQuiz(null, ctx)).toBeNull();
    expect(normalizeQuiz("x", ctx)).toBeNull();
    const other = { id: "a9", title: "Old" };
    expect(normalizeQuiz({ subject: { kind: "exam", id: "a9", title: "Old" } }, { exam: other })?.subject).toMatchObject({ id: "a9" });
    expect(normalizeQuiz({ subject: { kind: "exam", id: "a9", title: "Old" } }, ctx)?.subject).toEqual({ kind: "exam", id: "a1", title: "Midterm 1" });
    expect(normalizeQuiz({ subject: { kind: "exam", id: "a9", title: "Old" } }, noExam)?.subject).toEqual({ kind: "course" });
    // Another exam picked in the dialog (title only) is kept.
    expect(normalizeQuiz({ subject: { kind: "exam", id: null, title: "Final" } }, ctx)?.subject).toEqual({ kind: "exam", id: null, title: "Final" });
    expect(normalizeQuiz({ subject: { kind: "own", concepts: ["n1", 3, "n1"] }, length: "deep", preset: 7, types: ["mc", null] }, ctx)).toEqual({
      subject: { kind: "own", concepts: ["n1"] },
      length: "deep",
      preset: null,
      types: ["mc"],
    });
    // An empty hand pick falls back to the hub's subject.
    expect(normalizeQuiz({ subject: { kind: "own", concepts: [] } }, ctx)?.subject).toMatchObject({ kind: "exam" });
  });
});

describe("resolveQuiz", () => {
  it("reads lengths, styles and minutes from the config", () => {
    const r = resolveQuiz(base(), ctx, CONFIG, TILES);
    expect(r).toMatchObject({ length: "standard", questions: 12, preset: "ai_next_exam", presetName: "Best for next exam", types: ["mc", "short"], blocked: null, purpose: "Midterm 1" });
    // 12 questions at the mean of 45 s and 90 s.
    expect(r.minutes).toBe(14);
    expect(resolveQuiz(base({ length: "gone", preset: "gone" }), ctx, CONFIG, TILES)).toMatchObject({ length: "standard", preset: "ai_next_exam" });
  });

  it("an exam is the hub's scope, neediest first; another exam is its title on /setup", () => {
    expect(resolveQuiz(base(), ctx, CONFIG, TILES).concepts.map((t) => t.concept_id)).toEqual(["n1", "n2"]);
    const final = base({ subject: { kind: "exam", id: null, title: "final" } });
    expect(resolveQuiz(final, ctx, CONFIG, TILES).concepts.map((t) => t.concept_id)).toEqual(["n2", "n3"]);
    expect(resolveQuiz(base({ subject: { kind: "exam", id: null, title: "Quiz 9" } }), ctx, CONFIG, TILES).blocked).toBe("No concepts are linked to Quiz 9 yet.");
  });

  it("the whole course sends the neediest, as many as there are questions", () => {
    const r = resolveQuiz(base({ subject: { kind: "course" }, length: "quick" }), noExam, CONFIG, TILES.concat(TILES.map((t) => ({ ...t, concept_id: `${t.concept_id}b`, need: 0 }))));
    expect(r.concepts).toHaveLength(5);
    expect(r.concepts[0].concept_id).toBe("n4");
    expect(r.purpose).toBe("Whole course");
  });

  it("blocks with a reason", () => {
    expect(resolveQuiz(base(), ctx, CONFIG, []).blocked).toBe(NO_CONCEPTS);
    expect(resolveQuiz(base({ subject: { kind: "own", concepts: ["zz"] } }), ctx, CONFIG, TILES).blocked).toBe("Pick at least one concept.");
    expect(resolveQuiz(base({ preset: "custom", types: ["mc"] }), ctx, CONFIG, TILES).blocked).toBe("Pick at least two question types.");
  });

  it("offers one exam mix and the custom mix", () => {
    expect(stylePresets(CONFIG, TILES).map((p) => p.key)).toEqual(["ai_next_exam", "learn", "custom"]);
    expect(stylePresets(CONFIG, TILES.map((t) => ({ ...t, exams: [] }))).map((p) => p.key)).toEqual(["exam_style", "learn", "custom"]);
  });
});

describe("quizBody", () => {
  it("a preset sends its own types, the exam as the purpose", () => {
    const body = quizBody(resolveQuiz(base({ length: "deep" }), ctx, CONFIG, TILES), CONFIG, { courseId: "c1", entry: "hub_up_next" });
    expect(body).toEqual({ course_id: "c1", entry: "hub_up_next", length: "deep", preset: "ai_next_exam", types: ["mc", "short"], concepts: ["n1", "n2"], purpose: "Midterm 1" });
  });

  it("a custom mix sends preset custom and the picked types, never an empty list", () => {
    const r = resolveQuiz(base({ preset: "custom", types: ["short", "mc", "gone"] }), ctx, CONFIG, TILES);
    const body = quizBody(r, CONFIG, { courseId: "c1", entry: "hub_up_next" });
    expect(body.preset).toBe("custom");
    expect(body.types).toEqual(["mc", "short"]);
    // Custom minutes: the picked types' own times.
    expect(r.minutes).toBe(14);
  });
});

describe("the bar's line and options", () => {
  it("names the subject alone until the config is read, then its concepts and minutes", () => {
    expect(quizSummary(base(), ctx, null)).toBe("Midterm 1");
    expect(quizSummary(base(), ctx, { config: CONFIG, tiles: TILES })).toMatch(/^Midterm 1 · 2 concepts · about \d+ min$/);
    expect(quizSummary(base({ subject: { kind: "own", concepts: ["n1", "n2", "n3"] }, length: "quick", preset: "custom", types: ["mc", "short"] }), ctx, { config: CONFIG, tiles: TILES }))
      .toMatch(/^Your pick · 3 concepts · about \d+ min · Custom mix$/);
    expect(quizSummary(base({ subject: { kind: "course" } }), ctx, null)).toBe("Whole course");
  });

  it("More options: what it starts from, the Concepts tiles' lines, the footer's line", () => {
    expect(startsFrom(ctx)).toBe("Starts from Midterm 1, as picked on the Study page");
    expect(startsFrom(noExam)).toBe("Starts from the whole course, as picked on the Study page");
    expect(followSub(ctx, TILES, 12)).toBe("Midterm 1 · 2 concepts");
    expect(followSub(noExam, TILES, 12)).toBe("Whole course · 4 concepts");
    expect(ownSub(0)).toBe("Choose concepts");
    expect(ownSub(3)).toBe("3 picked");
    expect(footerSummary(base().subject, resolveQuiz(base(), ctx, CONFIG, TILES))).toBe("12 questions on Midterm 1 · about 14 min");
    const own = base({ subject: { kind: "own", concepts: ["n3"] }, length: "quick" });
    expect(footerSummary(own.subject, resolveQuiz(own, ctx, CONFIG, TILES))).toBe("5 questions on your 1 concept · about 6 min");
    expect(footerSummary({ kind: "course" }, resolveQuiz(base({ subject: { kind: "course" } }), noExam, CONFIG, TILES))).toMatch(/^12 questions on the whole course · about \d+ min$/);
    expect(copySummary(resolveQuiz(base(), ctx, CONFIG, TILES), "Homework 2.pdf")).toBe("Up to 12 questions in the format of Homework 2.pdf");
  });
});
