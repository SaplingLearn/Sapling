// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));

import { CourseCard } from "./CourseCard";

afterEach(cleanup);

const base = { course_id: "c1", semester: "Fall 2025", percent: null, letter: null, graded_count: 0, total_count: 0 };

describe("CourseCard", () => {
  it("shows the code, or the name for a course with no code", () => {
    render(<CourseCard course={{ ...base, course_code: "CS101", course_name: "Intro" }} variant="default" courseColor="#4e873c" />);
    expect(screen.getByText("CS101")).toBeInTheDocument();
    cleanup();
    render(<CourseCard course={{ ...base, course_code: "", course_name: "Writing Seminar" }} variant="default" courseColor="#4e873c" />);
    const both = screen.getAllByText("Writing Seminar");
    expect(both).toHaveLength(2);
    // In the header a long name is held to two lines, so the grade keeps its place.
    expect(both[0].className).toMatch(/(^|\s)line-clamp-2(\s|$)/);
    expect(both[0].className).toMatch(/(^|\s)min-h-0(\s|$)/);

  });
});
