import { describe, expect, it } from "vitest";
import { returnToSource, sourceLabel } from "./exits";
import { initialSession } from "./machine";
import type { QuizConfig, QuizPrefs, QuizSession, QuizSource } from "./types";

const CONFIG: QuizConfig = {
  num_questions: { min: 1, max: 10, options: [3, 5, 10] },
  difficulties: ["easy", "medium", "hard", "adaptive"],
  question_types: ["multiple_choice"],
};
const PREFS: QuizPrefs = { count: null, difficulty: null, feedback: "at-end" };

function sessionFrom(source: QuizSource, concept?: string): QuizSession {
  return initialSession({ source, concept }, CONFIG, PREFS);
}

describe("returnToSource", () => {
  it("honours an explicit same-origin return", () => {
    expect(returnToSource(sessionFrom({ kind: "dashboard", returnTo: "/dashboard?node=n1" })))
      .toBe("/dashboard?node=n1");
    expect(returnToSource(sessionFrom({ kind: "notes", returnTo: "/notetaker?note=n7" })))
      .toBe("/notetaker?note=n7");
  });

  it("falls back to the dashboard with the concept's card open", () => {
    expect(returnToSource(sessionFrom({ kind: "link" }, "node-1"))).toBe("/dashboard?node=node-1");
    expect(returnToSource(sessionFrom({ kind: "nav" }))).toBe("/dashboard");
  });

  it("a return saved before the Tree page went lands on the dashboard, query and all", () => {
    expect(returnToSource(sessionFrom({ kind: "tree", returnTo: "/tree?node=n1" }))).toBe("/dashboard?node=n1");
    expect(returnToSource(sessionFrom({ kind: "tree", returnTo: "/tree" }))).toBe("/dashboard");
    // Only that path: a page whose name merely starts the same is left alone.
    expect(returnToSource(sessionFrom({ kind: "link", returnTo: "/trees" }))).toBe("/trees");
  });

  it("encodes a concept id with URL-hostile characters", () => {
    expect(returnToSource(sessionFrom({ kind: "link" }, "a b&c"))).toBe("/dashboard?node=a%20b%26c");
  });

  it("re-checks the stored return — localStorage is not trusted input", () => {
    const poisoned = sessionFrom({ kind: "tree", conceptId: "n1" });
    poisoned.source.returnTo = "https://evil.com";
    expect(returnToSource(poisoned)).toBe("/dashboard?node=n1");
  });

  it("never lands on /learn", () => {
    for (const kind of ["tree", "dashboard", "notes", "nav", "link", "quiz"] as const) {
      expect(returnToSource(sessionFrom({ kind }))).not.toContain("/learn");
    }
  });
});

describe("sourceLabel", () => {
  it("names the origin", () => {
    expect(sourceLabel("notes")).toBe("Back to your note");
    expect(sourceLabel("dashboard")).toBe("Back to dashboard");
  });

  it("reads as the dashboard for every other origin (the old tree's too), matching the fallback exit", () => {
    for (const kind of ["tree", "nav", "link", "quiz"] as const) {
      expect(sourceLabel(kind)).toBe("Back to dashboard");
    }
  });
});
