// @vitest-environment jsdom
/**
 * The course page's always-open predictor and its list focus:
 *  - a tried score stops predicting once that assignment is graded some other
 *    way (here a Gradescope sync), so "Predicted" never outlives the scores
 *    it came from;
 *  - focusing a category (composition bar, or 1–9) clears a list filter that
 *    hides it, then scrolls to it.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/components/ToastProvider", () => ({
  useToast: () => ({ show: vi.fn(), dismiss: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));
vi.mock("@/lib/api", () => ({
  getGradebookCourse: vi.fn(),
  bulkUpdateCategories: vi.fn(),
  deleteCategory: vi.fn(),
  createGradedAssignment: vi.fn(),
  updateGradedAssignment: vi.fn(),
  deleteGradedAssignment: vi.fn(),
  setLetterScale: vi.fn(),
  setCurveSettings: vi.fn(),
}));
vi.mock("next/link", () => ({
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/TopBar", () => ({
  TopBar: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div>,
}));
vi.mock("@/components/Gradebook/CourseGradescope", () => ({
  CourseGradescope: ({ onSynced }: { onSynced: () => void }) => (
    <button type="button" onClick={onSynced}>sync</button>
  ),
}));
// The list as far as these tests need it: its filter, and a group per shown
// category under the id the page scrolls to.
vi.mock("@/components/Gradebook/AssignmentList", () => ({
  AssignmentList: ({ filter, onFilterChange }: { filter: string; onFilterChange: (f: string) => void }) => (
    <div data-testid="list" data-filter={filter}>
      <button type="button" onClick={() => onFilterChange("cat2")}>filter exams</button>
      {(filter === "" || filter === "cat1") && <section id="category-cat1">Homework</section>}
      {(filter === "" || filter === "cat2") && <section id="category-cat2">Exams</section>}
    </div>
  ),
}));

import { GradebookCourseScreen } from "./Course";
import { getGradebookCourse } from "@/lib/api";
import type { GradebookCourse, GradedAssignment } from "@/lib/types";

function assignment(id: string, categoryId: string, points: number | null): GradedAssignment {
  return {
    id, title: id, course_id: "c1", category_id: categoryId, points_possible: 10,
    points_earned: points, due_date: null, assignment_type: null, notes: null,
    source: "manual", curve_class_mean: null, curve_class_sd: null,
    curve_avg_target: null, curve_sd_delta: null,
  };
}

function course(a2Points: number | null): GradebookCourse {
  return {
    course_id: "c1", course_code: "CS101", course_name: "Intro", semester: "Fall 2025",
    percent: null, letter: null, letter_scale: null, curve_mode: "raw",
    curve_avg_target: null, curve_sd_delta: null,
    categories: [
      { id: "cat1", name: "Homework", weight: 50, sort_order: 0, drop_lowest: 0 },
      { id: "cat2", name: "Exams", weight: 50, sort_order: 1, drop_lowest: 0 },
    ],
    assignments: [assignment("a1", "cat1", 8), assignment("a2", "cat2", a2Points)],
    dropped_assignment_ids: [],
  };
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  vi.mocked(getGradebookCourse).mockResolvedValue(course(null));
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState({}, "", "/gradebook/c1");
});

describe("the predictor", () => {
  it("stops predicting once the tried assignment is graded by a sync", async () => {
    render(<GradebookCourseScreen courseId="c1" />);
    const predictor = await screen.findByTestId("gradebook-predictor");
    expect(screen.queryByTestId("gradebook-predicted")).toBeNull();

    fireEvent.change(predictor.querySelector('input[type="range"]')!, { target: { value: "6" } });
    expect(await screen.findByTestId("gradebook-predicted")).toBeInTheDocument();

    vi.mocked(getGradebookCourse).mockResolvedValue(course(9));
    fireEvent.click(screen.getByRole("button", { name: "sync" }));
    await waitFor(() => expect(screen.queryByTestId("gradebook-predicted")).toBeNull());
  });
});

describe("focusing a category", () => {
  it("clears a filter that hides it, then scrolls to it", async () => {
    const user = userEvent.setup();
    render(<GradebookCourseScreen courseId="c1" />);
    await user.click(await screen.findByRole("button", { name: "filter exams" }));
    expect(document.getElementById("category-cat1")).toBeNull();

    await user.keyboard("1"); // the first category, Homework
    await waitFor(() => expect(screen.getByTestId("list")).toHaveAttribute("data-filter", ""));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(document.getElementById("category-cat1"));
  });
});
