import { describe, expect, it } from "vitest";

import { CONFIG, TILES } from "../../quizV2/launcher/fixtures";
import { NO_CONCEPTS } from "../../quizV2/list/useQuizPlan";
import {
  normalizeQuiz,
  quizBody,
  quizChips,
  quizDefaults,
  resolveQuiz,
  stylePresets,
  subjectOptions,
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

describe("chips and options", () => {
  it("names the subject alone until the config is read, then its count and style", () => {
    expect(quizChips(base(), null)).toEqual([{ key: "subject", label: "Midterm 1" }]);
    expect(quizChips(base(), { config: CONFIG, tiles: TILES }).map((c) => c.label)).toEqual(["Midterm 1", "12 questions", "Best for next exam"]);
    expect(quizChips(base({ subject: { kind: "own", concepts: ["n1", "n2", "n3"] }, length: "quick", preset: "custom" }), { config: CONFIG, tiles: TILES }).map((c) => c.label))
      .toEqual(["3 concepts", "5 questions", "Custom mix"]);
    expect(quizChips(base({ subject: { kind: "course" } }), null)[0].label).toBe("Whole course");
  });

  it("Studying for: the hub's exam first, the other exams, the course, a hand pick", () => {
    const options = subjectOptions(ctx, TILES, 0);
    expect(options.map((o) => o.label)).toEqual(["Midterm 1", "Final", "Whole course", "My own pick"]);
    expect(options[0].sub).toBe("2 concepts");
    expect(options[3].sub).toBe("Choose concepts");
    expect(subjectOptions(ctx, TILES, 2)[3].sub).toBe("2 picked");
  });
});
