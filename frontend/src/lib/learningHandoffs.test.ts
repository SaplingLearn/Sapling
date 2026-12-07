import { describe, expect, it } from "vitest";
import {
  handoffLearnHref,
  handoffPracticeDueHref,
  handoffQuizConceptHref,
  handoffStudyHref,
  handoffTreeHref,
  practiceUnavailableHandoffCtas,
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
