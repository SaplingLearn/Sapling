import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EnrolledCourse } from "./api/academics";
import type { GradescopeCourse } from "./api/gradescope";
import { linkGradescopeCourse, listGradescopeLinks, syncGradescopeCourse } from "./api/gradescope";
import { matchGradescopeCourses, syncMatchingGradescopeCourses } from "./gradescopeMatching";

vi.mock("./api/gradescope", () => ({
  linkGradescopeCourse: vi.fn(),
  listGradescopeLinks: vi.fn(),
  syncGradescopeCourse: vi.fn(),
}));

const sapling: EnrolledCourse = {
  enrollment_id: "e1",
  course_id: "cs112",
  course_code: "CS 112",
  course_name: "Data Structures",
  school: "BU",
  department: "CS",
  color: null,
  nickname: null,
  node_count: 0,
  enrolled_at: "2026-09-01",
  term: "Fall 2026",
  terms: ["Spring 2026", "Fall 2026"],
};

const gradescope: GradescopeCourse = {
  id: "123",
  name: "cs-112",
  full_name: "Data Structures",
  semester: "Fall",
  year: "2026",
  num_assignments: "3",
};

describe("matchGradescopeCourses", () => {
  it("matches a normalized course code and disambiguates repeat enrollments by term", () => {
    expect(matchGradescopeCourses([sapling], [gradescope])).toMatchObject([
      { courseId: "cs112", semester: "Fall 2026", gradescopeId: "123" },
    ]);
  });

  it("leaves courses in another term and ambiguous same-term names unlinked", () => {
    expect(matchGradescopeCourses([sapling], [{ ...gradescope, year: "2025" }])).toEqual([]);
    expect(matchGradescopeCourses([sapling], [gradescope, { ...gradescope, id: "456" }])).toEqual([]);
    expect(matchGradescopeCourses([sapling, { ...sapling, course_id: "other" }], [gradescope])).toEqual([]);
  });
});

describe("syncMatchingGradescopeCourses", () => {
  beforeEach(() => {
    vi.mocked(linkGradescopeCourse).mockReset().mockResolvedValue(undefined as never);
    vi.mocked(listGradescopeLinks).mockReset().mockResolvedValue({ links: [] } as never);
    vi.mocked(syncGradescopeCourse).mockReset()
      .mockResolvedValue({ inserted: 1, updated: 0, skipped: 0, failed: 0 } as never);
  });

  it("links an unlinked match, then syncs it", async () => {
    const result = await syncMatchingGradescopeCourses("u1", [sapling], [gradescope]);

    expect(linkGradescopeCourse).toHaveBeenCalledWith("u1", "cs112", "123", "Fall 2026");
    expect(syncGradescopeCourse).toHaveBeenCalledWith("u1", "cs112", "Fall 2026");
    expect(result).toEqual({ synced: 1, failed: 0, unmatched: 0 });
  });

  it("never replaces a link the student already chose", async () => {
    vi.mocked(listGradescopeLinks).mockResolvedValue({
      links: [{ id: "l1", sapling_course_id: "cs112", gradescope_course_id: "999", last_synced_at: null }],
    } as never);

    await syncMatchingGradescopeCourses("u1", [sapling], [gradescope]);

    expect(linkGradescopeCourse).not.toHaveBeenCalled();
    expect(syncGradescopeCourse).toHaveBeenCalledWith("u1", "cs112", "Fall 2026");
  });

  it("counts only courses in the student's Sapling terms as unmatched", async () => {
    const older = { ...gradescope, id: "old", name: "cs-111", full_name: "Intro", year: "2025" };
    const current = { ...gradescope, id: "new", name: "ma-123", full_name: "Calculus" };

    const result = await syncMatchingGradescopeCourses("u1", [sapling], [gradescope, older, current]);

    expect(result.unmatched).toBe(1);
  });
});
