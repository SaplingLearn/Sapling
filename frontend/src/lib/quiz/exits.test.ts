import { describe, expect, it } from "vitest";
import { backLink, cancelTarget, returnToSource, sourceLabel } from "./exits";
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

describe("cancelTarget", () => {
  it("returns to the origin when there was one", () => {
    expect(cancelTarget(sessionFrom({ kind: "notes", returnTo: "/notetaker?note=n7" })))
      .toBe("/notetaker?note=n7");
    expect(cancelTarget(sessionFrom({ kind: "tree", returnTo: "/tree?node=n1" })))
      .toBe("/dashboard?node=n1");
  });

  it("goes to the dashboard when the quiz was opened cold", () => {
    expect(cancelTarget(sessionFrom({ kind: "nav" }))).toBe("/dashboard");
  });
});

describe("backLink", () => {
  it("returns to where the quiz was opened from, named for that page", () => {
    expect(backLink({ kind: "link", returnTo: "/study?course=c1" })).toEqual({ href: "/study?course=c1", label: "Study" });
    expect(backLink({ kind: "dashboard", returnTo: "/dashboard" })).toEqual({ href: "/dashboard", label: "Dashboard" });
    expect(backLink({ kind: "tree", returnTo: "/tree?node=n1" })).toEqual({ href: "/dashboard?node=n1", label: "Dashboard" });
  });

  it("goes to the Study hub when the quiz has no origin", () => {
    expect(backLink({ kind: "nav" })).toEqual({ href: "/study", label: "Study" });
  });

  it("never follows an unsafe return", () => {
    expect(backLink({ kind: "link", returnTo: "https://evil.com" })).toEqual({ href: "/study", label: "Study" });
  });

  it("names the Tutor for a quiz opened from it", () => {
    expect(backLink({ kind: "link", returnTo: "/learn?resume=s1" })).toEqual({ href: "/learn?resume=s1", label: "Tutor" });
    expect(backLink({ kind: "link", returnTo: "/learn" }, (path) => path.startsWith("/learn"))).toEqual({ href: "/dashboard", label: "Dashboard" });
  });

  it("says plain Back for a page it has no name for", () => {
    expect(backLink({ kind: "link", returnTo: "/calendar" })).toEqual({ href: "/calendar", label: "Back" });
  });

  it("goes to the Dashboard when the page it would return to is hidden from this student", () => {
    const studyHidden = (path: string) => path.startsWith("/study");
    // No origin: the Study hub is the default, and it is hidden (hide_study).
    expect(backLink({ kind: "nav" }, studyHidden)).toEqual({ href: "/dashboard", label: "Dashboard" });
    expect(backLink({ kind: "link", returnTo: "/study?course=c1" }, studyHidden)).toEqual({ href: "/dashboard", label: "Dashboard" });
    // A visible origin is still honoured.
    expect(backLink({ kind: "notes", returnTo: "/notetaker?note=n7" }, studyHidden)).toEqual({ href: "/notetaker?note=n7", label: "Notes" });
    // The check is on the path that will be followed, never on an unsafe one.
    expect(backLink({ kind: "link", returnTo: "https://evil.com" }, () => false)).toEqual({ href: "/study", label: "Study" });
  });
});
