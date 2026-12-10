import { describe, expect, it } from "vitest";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphNode } from "@/lib/types";
import { colorFor, nextConceptInQueue } from "./proposals";
import type { QuizScope, QuizSession } from "./types";

function node(over: Partial<GraphNode> & { id: string }): GraphNode {
  return {
    concept_name: over.id,
    mastery_score: 0.3,
    mastery_tier: "struggling",
    times_studied: 1,
    last_studied_at: null,
    subject: "CS",
    course_id: "course-a",
    ...over,
  };
}

function course(over: Partial<EnrolledCourse> & { course_id: string }): EnrolledCourse {
  return {
    enrollment_id: `e-${over.course_id}`,
    course_code: "CS 101",
    course_name: "Intro",
    school: "BU",
    department: "CS",
    color: "#123456",
    nickname: null,
    node_count: 0,
    enrolled_at: "2026-01-01T00:00:00Z",
    term: "Fall 2026",
    ...over,
  };
}

describe("nextConceptInQueue", () => {
  const nodes = [
    node({ id: "n1", concept_name: "Recursion" }),
    node({ id: "n2", concept_name: "Big-O" }),
    node({ id: "n3", concept_name: "  Tail calls  " }),
  ];

  function session(scope: QuizScope, queueIndex: number): QuizSession {
    return { scope, queueIndex } as QuizSession;
  }

  it("names the concept after the current one in a due queue", () => {
    expect(nextConceptInQueue(session({ kind: "due", queue: ["n1", "n2"] }, 0), nodes))
      .toEqual({ id: "n2", name: "Big-O" });
  });

  it("names it in a course queue too, and trims the label", () => {
    const scope: QuizScope = { kind: "course", courseId: "course-a", queue: ["n1", "n3"] };
    expect(nextConceptInQueue(session(scope, 0), nodes)).toEqual({ id: "n3", name: "Tail calls" });
  });

  it("returns null at the end of the queue", () => {
    expect(nextConceptInQueue(session({ kind: "due", queue: ["n1", "n2"] }, 1), nodes)).toBeNull();
    expect(nextConceptInQueue(session({ kind: "due", queue: [] }, 0), nodes)).toBeNull();
  });

  it("returns null for a scope that has no queue at all", () => {
    expect(nextConceptInQueue(session({ kind: "concept", conceptId: "n1" }, 0), nodes)).toBeNull();
    expect(nextConceptInQueue(session({ kind: "missed", conceptId: "n1", missedCount: 2 }, 0), nodes))
      .toBeNull();
  });

  it("returns null rather than guessing when the next id is not in the loaded graph", () => {
    // It is a LABEL. The exit's existence is decided from the queue, which needs
    // no graph — so an unnamed button beats an invented name.
    expect(nextConceptInQueue(session({ kind: "due", queue: ["n1", "off-scope"] }, 0), nodes))
      .toBeNull();
    expect(nextConceptInQueue(
      session({ kind: "due", queue: ["n1", "blank"] }, 0),
      [...nodes, node({ id: "blank", concept_name: "   " })],
    )).toBeNull();
  });
});

describe("colorFor", () => {
  it("prefers the node's own course colour, then the course record", () => {
    expect(colorFor(node({ id: "n", course_color: "#111111" }), course({ course_id: "course-a", color: "#222222" })))
      .toBe("#111111");
    expect(colorFor(node({ id: "n" }), course({ course_id: "course-a", color: "#222222" })))
      .toBe("#222222");
  });

  it("falls back to a deterministic palette entry", () => {
    const a = colorFor(node({ id: "n", course_id: "course-a" }), null);
    const b = colorFor(node({ id: "m", course_id: "course-a" }), null);
    expect(a).toMatch(/^#/);
    expect(a).toBe(b);
  });
});
