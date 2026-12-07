// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { GradedAssignment } from "@/lib/types";
import { AssignmentList } from "./AssignmentList";

afterEach(cleanup);

it("displays the synced score and its Gradescope link after the gradebook refreshes", () => {
  const assignment: GradedAssignment = {
    id: "assignment",
    title: "Homework",
    course_id: "course",
    category_id: null,
    points_possible: 10,
    points_earned: null,
    due_date: null,
    assignment_type: null,
    notes: null,
    source: "gradescope",
    curve_class_mean: null,
    curve_class_sd: null,
    curve_avg_target: null,
    curve_sd_delta: null,
  };
  const actions = { onAdd: vi.fn(), onEditGrade: vi.fn(), onEditFull: vi.fn() };
  const { rerender } = render(
    <AssignmentList assignments={[assignment]} categories={[]} {...actions} />,
  );
  expect(screen.queryByRole("link", { name: /Gradescope/ })).toBeNull();

  const synced = {
    ...assignment,
    points_earned: 9,
    gradescope_assignment_path: "/courses/42/assignments/101/submissions/123",
  };
  rerender(<AssignmentList assignments={[synced]} categories={[]} {...actions} />);

  expect(screen.getByRole("spinbutton", { name: "Points earned for Homework" })).toHaveValue(9);
  expect(screen.getByRole("link", { name: /View Homework on Gradescope/ })).toHaveAttribute(
    "href",
    "https://www.gradescope.com/courses/42/assignments/101/submissions/123",
  );
});

