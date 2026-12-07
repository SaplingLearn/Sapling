import { LEARNING_COPY } from "@/lib/learningCopy";
import { describe, expect, it } from "vitest";
import {
  handoffLearnHref,
  handoffPracticeDueHref,
  handoffQuizConceptHref,
  handoffStudyHref,
  handoffTreeHref,
  practiceUnavailableHandoffCtas,
  quizSummaryCtas,
  retentionEmptyHandoffCtas,
} from "./learningHandoffs";

describe("href builders", () => {
  it("courses Study and Learn with mode=socratic", () => {
    expect(handoffStudyHref("c1")).toBe("/study?course=c1");
    expect(handoffStudyHref(null)).toBe("/study");
    expect(handoffLearnHref({ conceptId: "n1", conceptName: "Recursion", courseId: "c1" })).toBe(
      "/learn?topic=Recursion&concept=n1&mode=socratic&course=c1",
    );
  });

  it("Quiz concept deep-links with start=1 and a Study return", () => {
    expect(handoffQuizConceptHref("n1", { courseId: "c1" })).toBe(
      "/quiz?concept=n1&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1",
    );
  });

  it("Practice what's due feeds due[] as a scope=due queue, else course+start (W3.3c)", () => {
    expect(handoffPracticeDueHref("c1", ["arr", "loop"])).toBe(
      "/quiz?scope=due&queue=arr%2Cloop&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1",
    );
    expect(handoffPracticeDueHref("c1", [])).toBe(
      "/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1",
    );
  });

  it("Tree prefers a node, else a course", () => {
    expect(handoffTreeHref({ nodeId: "n1" })).toBe("/dashboard?node=n1");
    expect(handoffTreeHref({ courseId: "c1" })).toBe("/dashboard?course=c1");
    expect(handoffTreeHref({})).toBe("/dashboard");
  });
});

describe("retentionEmptyHandoffCtas", () => {
  it("offers Review and Open Tutor when visible", () => {
    const links = retentionEmptyHandoffCtas({
      courseId: "c1",
      visibility: { study: true, tutor: true },
    });
    expect(links.map((l) => [l.testId, l.href])).toEqual([
      ["retention-study-link", "/study?course=c1"],
      ["retention-tutor-link", "/learn?mode=socratic&course=c1"],
    ]);
  });
});

describe("practiceUnavailableHandoffCtas", () => {
  it("Quiz only when a concept id is present", () => {
    expect(
      practiceUnavailableHandoffCtas({
        courseId: "c1",
        conceptIds: [],
        visibility: { study: true, quiz: true },
      }).map((l) => l.key),
    ).toEqual(["study"]);
    expect(
      practiceUnavailableHandoffCtas({
        courseId: "c1",
        conceptIds: ["n9"],
        visibility: { study: true, quiz: true },
      }).map((l) => l.testId),
    ).toEqual(["loop-practice-study-link", "loop-practice-quiz-link"]);
  });
});

// ── the quiz summary's exits (step 11b; §19.3.6) ────────────────────────────

describe("quizSummaryCtas", () => {
  const ALL = { study: true, tutor: true, quiz: true, tree: true };

  it("names the concept the Tutor would repair", () => {
    // This CTA sits under a list of concepts; a bare "Learn" would not say
    // which one.
    const [cta] = quizSummaryCtas({
      handoffs: [{ key: "tutor", concept_id: "n1", concept_name: "Meiosis", course_id: "c1" }],
      visibility: ALL,
    });
    expect(cta.label).toContain("Meiosis");
    expect(cta.href).toContain("concept=n1");
    expect(cta.href).toContain("course=c1");
  });

  it("falls back to the Tutor home when the backend names no concept", () => {
    const [cta] = quizSummaryCtas({
      handoffs: [{ key: "tutor" }],
      visibility: ALL,
    });
    expect(cta.label).toBe(LEARNING_COPY.openTutor);
  });

  it("sends a due student to the loop's own queue", () => {
    // §9.3: the review queue serves it, not a list the quiz invents.
    const [cta] = quizSummaryCtas({
      handoffs: [{ key: "study", course_id: "c1" }],
      visibility: ALL,
    });
    expect(cta.label).toBe(LEARNING_COPY.practiceDue);
  });

  it("offers nothing for a surface the student cannot see", () => {
    // The nav flags hide whole features; a link to a hidden one is a dead
    // end that redirects.
    expect(
      quizSummaryCtas({
        handoffs: [{ key: "tutor", concept_id: "n1", concept_name: "Meiosis" }],
        visibility: { ...ALL, tutor: false },
      }),
    ).toEqual([]);
  });

  it("returns nothing when the backend offered nothing", () => {
    // Which is what it does when no answer became evidence: there is no
    // next step, and inventing one would act on a number we do not have.
    expect(quizSummaryCtas({ handoffs: [], visibility: ALL })).toEqual([]);
  });

  it("keeps the backend's order, which is best first", () => {
    const ctas = quizSummaryCtas({
      handoffs: [
        { key: "tutor", concept_id: "n1", concept_name: "Meiosis" },
        { key: "study", course_id: "c1" },
      ],
      visibility: ALL,
    });
    expect(ctas.map((c) => c.key)).toEqual(["tutor", "study"]);
  });
});
