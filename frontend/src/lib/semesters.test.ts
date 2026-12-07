import { describe, expect, it } from "vitest";
import {
  addTermLabel,
  courseTermLabels,
  currentTerm,
  resolveTerms,
  semesterTabLabels,
  termHasEnded,
  termRankFromLabel,
} from "./semesters";
import type { EnrolledCourse, Semester } from "./api";

/**
 * The four terms seeded by migration 0019, verbatim. Keeping the real rows
 * here means these tests would catch a drift between the client's
 * current-term rule and `services/academics.py::current_term`.
 */
const SEMESTERS: Semester[] = [
  { id: "fall-2026", term: "Fall", year: 2026, label: "Fall 2026", start_date: "2026-08-24", end_date: "2027-01-03", sort_key: 20263 },
  { id: "summer-2026", term: "Summer", year: 2026, label: "Summer 2026", start_date: "2026-05-18", end_date: "2026-08-23", sort_key: 20262 },
  { id: "spring-2026", term: "Spring", year: 2026, label: "Spring 2026", start_date: "2026-01-05", end_date: "2026-05-17", sort_key: 20261 },
  { id: "fall-2025", term: "Fall", year: 2025, label: "Fall 2025", start_date: "2025-08-25", end_date: "2026-01-04", sort_key: 20253 },
];

function course(course_id: string, term: string): EnrolledCourse {
  return {
    enrollment_id: `e-${course_id}`,
    course_id,
    course_code: course_id.toUpperCase(),
    course_name: course_id,
    school: "BU",
    department: "CS",
    color: null,
    nickname: null,
    node_count: 0,
    enrolled_at: "2026-01-01",
    term,
  };
}

describe("termRankFromLabel", () => {
  it("mirrors the sort_key formula (year * 10 + term ordinal)", () => {
    expect(termRankFromLabel("Fall 2025")).toBe(20253);
    expect(termRankFromLabel("Spring 2026")).toBe(20261);
    expect(termRankFromLabel("Summer 2026")).toBe(20262);
    expect(termRankFromLabel("Winter 2026")).toBe(20264);
  });

  it("is case- and order-insensitive", () => {
    expect(termRankFromLabel("fall 2025")).toBe(20253);
    expect(termRankFromLabel("2025 FALL")).toBe(20253);
  });

  it("ranks a bare year below every named term in it", () => {
    expect(termRankFromLabel("2025")).toBe(20250);
    expect(termRankFromLabel("2025")! < termRankFromLabel("Spring 2025")!).toBe(true);
  });

  it("returns null for a label with no year", () => {
    expect(termRankFromLabel("Fall")).toBeNull();
    expect(termRankFromLabel("")).toBeNull();
  });
});

describe("currentTerm", () => {
  it("picks the term whose date range contains today", () => {
    expect(currentTerm(SEMESTERS, "2026-03-01")?.label).toBe("Spring 2026");
    expect(currentTerm(SEMESTERS, "2025-09-10")?.label).toBe("Fall 2025");
    expect(currentTerm(SEMESTERS, "2026-07-01")?.label).toBe("Summer 2026");
  });

  it("includes both range endpoints", () => {
    expect(currentTerm(SEMESTERS, "2026-01-05")?.label).toBe("Spring 2026");
    expect(currentTerm(SEMESTERS, "2026-05-17")?.label).toBe("Spring 2026");
    // One day earlier is still the term that straddles the new year.
    expect(currentTerm(SEMESTERS, "2026-01-04")?.label).toBe("Fall 2025");
  });

  it("in a gap, picks the most recently started term, never a future one (#766)", () => {
    const gappy = SEMESTERS.filter((s) => s.id !== "summer-2026");
    // Summer gap with Fall 2026 already seeded: the term that just ended wins.
    expect(currentTerm(gappy, "2026-07-01")?.label).toBe("Spring 2026");
    // Well past the last seeded term.
    expect(currentTerm(SEMESTERS, "2030-04-01")?.label).toBe("Fall 2026");
    // Before the first seeded term: the soonest one.
    expect(currentTerm(SEMESTERS, "2001-04-01")?.label).toBe("Fall 2025");
  });

  it("takes the server's current term over the browser clock (#766)", () => {
    // Boundary day: the browser says Spring 2026 is still on, the server has
    // already rolled to Summer.
    expect(currentTerm(SEMESTERS, "2026-05-17", "summer-2026")?.label).toBe("Summer 2026");
  });

  it("falls back to the local rule when the server's id is missing or unknown", () => {
    expect(currentTerm(SEMESTERS, "2026-03-01", null)?.label).toBe("Spring 2026");
    expect(currentTerm(SEMESTERS, "2026-03-01", "no-such-term")?.label).toBe("Spring 2026");
  });

  it("breaks a range overlap on the higher sort_key, like the backend's order+limit", () => {
    const overlapping: Semester[] = [
      { id: "a", term: "Spring", year: 2026, label: "Spring 2026", start_date: "2026-01-01", end_date: "2026-12-31", sort_key: 20261 },
      { id: "b", term: "Fall", year: 2026, label: "Fall 2026", start_date: "2026-01-01", end_date: "2026-12-31", sort_key: 20263 },
    ];
    expect(currentTerm(overlapping, "2026-06-01")?.label).toBe("Fall 2026");
  });

  it("accepts a Date and reads it in local time", () => {
    // 23:30 local on the last day of Spring 2026. Converting via toISOString()
    // would roll this into the next day in any timezone east of UTC.
    const d = new Date(2026, 4, 17, 23, 30, 0);
    expect(currentTerm(SEMESTERS, d)?.label).toBe("Spring 2026");
  });

  it("returns null when there are no semesters", () => {
    expect(currentTerm([], "2026-03-01")).toBeNull();
    expect(currentTerm(null, "2026-03-01")).toBeNull();
    expect(currentTerm(undefined, "2026-03-01")).toBeNull();
  });

  it("ignores rows with missing date bounds instead of throwing", () => {
    const partial = [
      { id: "x", term: "Fall", year: 2025, label: "Fall 2025", start_date: "", end_date: "", sort_key: 20253 },
    ] as Semester[];
    expect(currentTerm(partial, "2025-09-10")?.label).toBe("Fall 2025");
  });
});

describe("courseTermLabels", () => {
  it("dedupes and orders most recent first", () => {
    const labels = courseTermLabels(
      [
        course("a", "Fall 2025"),
        course("b", "Spring 2026"),
        course("c", "Fall 2025"),
        course("d", "Fall 2026"),
      ],
      SEMESTERS,
    );
    expect(labels).toEqual(["Fall 2026", "Spring 2026", "Fall 2025"]);
  });

  it("skips courses with no term — a chip for them would filter to nothing", () => {
    expect(courseTermLabels([course("a", ""), course("b", "  ")], SEMESTERS)).toEqual([]);
  });

  it("still orders sensibly with no semesters payload", () => {
    const labels = courseTermLabels([course("a", "Fall 2025"), course("b", "Spring 2026")]);
    expect(labels).toEqual(["Spring 2026", "Fall 2025"]);
  });
});

describe("rollover helpers (enroll term, tabs, add target)", () => {
  const SPRING_27: Semester = { id: "spring-2027", term: "Spring", year: 2027, label: "Spring 2027", start_date: "2027-01-19", end_date: "2027-05-16", sort_key: 20271 };
  const FALL_27: Semester = { id: "fall-2027", term: "Fall", year: 2027, label: "Fall 2027", start_date: "2027-08-30", end_date: "2028-01-02", sort_key: 20273 };
  const ALL = [FALL_27, SPRING_27, ...SEMESTERS];

  it("termHasEnded compares the end date with the day, inclusive of the last day", () => {
    const fall = SEMESTERS[0];
    expect(termHasEnded(fall, "2027-01-03")).toBe(false);
    expect(termHasEnded(fall, "2027-01-04")).toBe(true);
    expect(termHasEnded({ ...fall, end_date: "" }, "2030-01-01")).toBe(false);
  });

  it("resolveTerms takes the server's enroll term, and falls back to the current term", () => {
    const withEnroll = resolveTerms(
      { semesters: ALL, current_term_id: "fall-2026", enroll_term_id: "spring-2027" },
      "2027-01-10",
      true,
    );
    expect(withEnroll.current?.id).toBe("fall-2026");
    expect(withEnroll.enroll?.id).toBe("spring-2027");

    const older = resolveTerms({ semesters: ALL, current_term_id: "fall-2026" }, "2026-12-03", true);
    expect(older.enroll?.id).toBe("fall-2026");

    const unknownId = resolveTerms(
      { semesters: ALL, current_term_id: "fall-2026", enroll_term_id: "nope" },
      "2026-12-03",
      true,
    );
    expect(unknownId.enroll?.id).toBe("fall-2026");
  });

  it("resolveTerms ignores the server's ids under the frozen test clock", () => {
    const frozen = resolveTerms(
      { semesters: ALL, current_term_id: "fall-2026", enroll_term_id: "spring-2027" },
      "2026-03-11",
      false,
    );
    expect(frozen.current?.id).toBe("spring-2026");
    expect(frozen.enroll?.id).toBe("spring-2026");
  });

  it("resolveTerms of nothing is empty, not a throw", () => {
    expect(resolveTerms(null, "2026-12-03", true)).toMatchObject({ semesters: [], current: null, enroll: null });
  });

  it("tabs are the held terms plus every term not yet ended, newest first", () => {
    const terms = resolveTerms(
      { semesters: ALL, current_term_id: "fall-2026", enroll_term_id: "fall-2026" },
      "2026-12-03",
      true,
    );
    expect(semesterTabLabels(["Fall 2025", "Fall 2026"], terms)).toEqual([
      "Fall 2027", "Spring 2027", "Fall 2026", "Fall 2025",
    ]);
    // After rollover a student who holds only past terms still gets the new one.
    const january = resolveTerms(
      { semesters: [SPRING_27, ...SEMESTERS], current_term_id: "spring-2027", enroll_term_id: "spring-2027" },
      "2027-01-25",
      true,
    );
    expect(semesterTabLabels(["Fall 2026"], january)).toEqual(["Spring 2027", "Fall 2026"]);
  });

  it("with no term list the tabs are the held terms alone", () => {
    expect(semesterTabLabels(["Fall 2025", "Spring 2026", ""], resolveTerms(null, "2026-12-03", true)))
      .toEqual(["Spring 2026", "Fall 2025"]);
  });

  it("an add goes to the viewed term unless it has ended, then to the enroll term", () => {
    const january = resolveTerms(
      { semesters: ALL, current_term_id: "spring-2027", enroll_term_id: "spring-2027" },
      "2027-01-25",
      true,
    );
    expect(addTermLabel("", january)).toBe("Spring 2027");
    expect(addTermLabel("Fall 2026", january)).toBe("Spring 2027");
    expect(addTermLabel("Spring 2027", january)).toBe("Spring 2027");
    // Pre-enrolling in an upcoming term.
    expect(addTermLabel("Fall 2027", january)).toBe("Fall 2027");
    // A held term the list does not carry is judged by its label's rank.
    expect(addTermLabel("Summer 2024", january)).toBe("Spring 2027");
    expect(addTermLabel("Winter 2031", january)).toBe("Winter 2031");
  });

  it("on the rollover evening the server's enroll term decides, not the browser's date", () => {
    // 7 pm US Eastern on Fall 2026's last day: the server's date is already
    // the next day and it enrolls into Spring 2027.
    const evening = resolveTerms(
      { semesters: ALL, current_term_id: "fall-2026", enroll_term_id: "spring-2027" },
      "2027-01-03",
      true,
    );
    expect(addTermLabel("Fall 2026", evening)).toBe("Spring 2027");
    // No tab offers the ended term to a student who holds nothing in it.
    expect(semesterTabLabels([], evening)).not.toContain("Fall 2026");
    expect(semesterTabLabels(["Fall 2026"], evening)).toContain("Fall 2026");
  });

  it("with no term list an add sends the viewed tab as before, or nothing", () => {
    const none = resolveTerms(null, "2027-01-25", true);
    expect(addTermLabel("", none)).toBeUndefined();
    expect(addTermLabel("Fall 2026", none)).toBe("Fall 2026");
  });
});
