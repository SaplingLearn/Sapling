// @vitest-environment jsdom
/**
 * Milestones in the Tutor: the Study hub's exams and their concept links,
 * read the Tutor's way.
 */
import React from "react";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: { all: vi.fn(), upcoming: vi.fn(), checklist: vi.fn(), guides: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  getAllAssignments: (...a: unknown[]) => api.all(...a), getUpcomingAssignments: (...a: unknown[]) => api.upcoming(...a),
}));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: (...a: unknown[]) => api.checklist(...a) }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: (...a: unknown[]) => api.guides(...a) }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));

import type { GraphNode } from "@/lib/data";
import { __resetMilestonesForTests, coveredConcepts, daysUntil, milestonesOf, readinessOf } from "./milestones";

const TODAY = new Date(2026, 10, 26, 12);
const iso = (days: number) => {
  const d = new Date(); d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const node = (id: string, name: string, skill: number | null): GraphNode =>
  ({ id, name, mastery_score: skill ?? 0, mastery_tier: skill == null ? "unexplored" : skill >= 0.8 ? "mastered" : skill >= 0.3 ? "learning" : "struggling", skill } as unknown as GraphNode);
// Midterm 2 covers stacks (Proficient), hash tables (Developing), collisions (Getting started) and queues (not started)
const NODES = [node("st", "Stacks", 0.9), node("ht", "Hash tables", 0.5), node("cr", "Collision resolution", 0.2), node("q", "Queues", null)];
const ASSIGNMENTS = [
  { id: "mid", user_id: "u1", title: "Midterm 2", due_date: iso(13), assignment_type: "exam", course_id: "c1" },
  { id: "hw", user_id: "u1", title: "HW 7", due_date: iso(6), assignment_type: "homework", course_id: "c1" },
  { id: "old", user_id: "u1", title: "Midterm 1", due_date: iso(-20), assignment_type: "exam", course_id: "c1" },
  { id: "ma", user_id: "u1", title: "Exam 3", due_date: iso(20), assignment_type: "exam", course_id: "c2" },
];
const CHECKLIST = { topics: [], assessment_concepts: { mid: ["st", "ht", "cr", "q"] } };

beforeEach(() => {
  __resetMilestonesForTests();
  api.all.mockResolvedValue({ assignments: ASSIGNMENTS });
  api.upcoming.mockResolvedValue({ assignments: ASSIGNMENTS.filter((a) => a.id !== "old") });
  api.checklist.mockResolvedValue(CHECKLIST);
  api.guides.mockResolvedValue({ guides: [
    { id: "g1", title: "Midterm 2 guide", course_id: "c1", scope_kind: "exam", scope_label: "Midterm 2" },
    { id: "g2", title: "Course guide", course_id: "c1", scope_kind: "course", scope_label: "CS 112" },
  ] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the milestone model", () => {
  it("every course's dated work still ahead, soonest first", () => {
    const ms = milestonesOf(ASSIGNMENTS as never, new Date());
    expect(ms.map((m) => [m.id, m.courseId, m.type, m.days])).toEqual([["hw", "c1", "Homework", 6], ["mid", "c1", "Exam", 13], ["ma", "c2", "Exam", 20]]);
    expect(daysUntil("2026-12-09", TODAY)).toBe(13);
  });

  it("readiness: Proficient is exam-ready; the levels present, high to low", () => {
    const covered = coveredConcepts(["st", "ht", "cr", "q", "gone"], NODES);
    expect(covered.map((c) => [c.id, c.level, c.ready])).toEqual([
      ["st", "profic", true], ["ht", "develop", false], ["cr", "novice", false], ["q", "not_started", false],
    ]);
    const r = readinessOf(covered);
    expect([r.ready, r.total]).toEqual([1, 4]);
    expect(r.counts).toEqual({ profic: 1, develop: 1, novice: 1, not_started: 1 });
  });
});
