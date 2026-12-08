import { describe, expect, it } from "vitest";
import type { EnrolledCourse } from "./api/academics";
import type { GradescopeCourse } from "./api/gradescope";
import { matchGradescopeCourses } from "./gradescopeMatching";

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
