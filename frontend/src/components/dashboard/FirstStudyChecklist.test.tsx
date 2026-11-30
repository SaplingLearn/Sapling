// @vitest-environment jsdom

import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDocuments, type EnrolledCourse } from "@/lib/api";

import { FirstStudyChecklist } from "./FirstStudyChecklist";

vi.mock("@/lib/api", () => ({ getDocuments: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ onNavigate, ...props }: ComponentProps<"a"> & { onNavigate?: () => void }) => (
    <a {...props} onClick={event => { event.preventDefault(); onNavigate?.(); }} />
  ),
}));

const firstCourse = {
  enrollment_id: "enrollment",
  course_id: "cs/101",
  course_name: "Computer Science",
  course_code: "CS 101",
  school: "BU",
  department: "CS",
  color: null,
  nickname: null,
  node_count: 0,
  enrolled_at: "2026-09-01",
  term: "Fall 2026",
} satisfies EnrolledCourse;

const secondCourse = { ...firstCourse, course_id: "ma 201", course_code: "MA 201" };
const onAddCourse = vi.fn();
const props = { userId: "student", hasStudyHistory: false, onAddCourse };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

describe("FirstStudyChecklist", () => {
  it("opens course management and advances to the enrolled course's Library", async () => {
    vi.mocked(getDocuments).mockResolvedValue({ documents: [
      { course_id: firstCourse.course_id, deleted_at: "2026-11-29" },
      { course_id: "old course" },
      { course_id: null },
    ] });
    const { rerender } = render(<FirstStudyChecklist {...props} courses={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a course" }));
    expect(onAddCourse).toHaveBeenCalledOnce();
    expect(getDocuments).not.toHaveBeenCalled();

    rerender(<FirstStudyChecklist {...props} courses={[firstCourse]} />);
    const link = await screen.findByRole("link", { name: "Add a document to CS 101" });
    expect(link.getAttribute("href")).toBe("/library?course=cs%2F101");
  });

  it("opens Study for a course with a document and remembers the handoff per account", async () => {
    vi.mocked(getDocuments).mockResolvedValue({ documents: [{ course_id: secondCourse.course_id }] });
    const courses = [firstCourse, secondCourse];
    const { rerender, unmount } = render(<FirstStudyChecklist {...props} courses={courses} />);
    const link = await screen.findByRole("link", { name: "Open Study for MA 201" });
    expect(link.getAttribute("href")).toBe("/study?course=ma%20201");
    fireEvent.click(link);
    expect(screen.queryByRole("region")).toBeNull();

    rerender(<FirstStudyChecklist {...props} userId="other-student" courses={courses} />);
    await screen.findByRole("link", { name: "Open Study for MA 201" });
    unmount();
    render(<FirstStudyChecklist {...props} courses={courses} />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(getDocuments).toHaveBeenCalledTimes(2);
  });

  it("retries a failed Library check without assuming the Library is empty", async () => {
    vi.mocked(getDocuments).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ documents: [] });
    render(<FirstStudyChecklist {...props} courses={[firstCourse]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByRole("link", { name: "Add a document to CS 101" });
    expect(getDocuments).toHaveBeenCalledTimes(2);
  });

  it("skips the checklist for students with study history", () => {
    render(<FirstStudyChecklist {...props} hasStudyHistory courses={[firstCourse]} />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(getDocuments).not.toHaveBeenCalled();
  });
});
