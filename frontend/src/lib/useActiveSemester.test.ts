import { describe, expect, it } from "vitest";
import {
  ACTIVE_SEMESTER_EPOCH_PENDING,
  distinctTerms,
  courseInTerm,
  judgeStoredSemester,
} from "./useActiveSemester";
import type { SemestersResponse } from "./api";

const c = (term: string) => ({ term });

// Note: there is deliberately no default-resolution helper here. The empty
// stored value IS the default and means "All semesters" (unscoped) — scoping
// only starts when the user picks a term in the Courses & Semesters hub
// (see ManageCoursesModal.test.tsx for that behavior).

describe("distinctTerms", () => {
  it("dedups preserving first-seen order and drops blanks", () => {
    expect(distinctTerms([c("Fall 2025"), c("Spring 2026"), c("Fall 2025"), c("")]))
      .toEqual(["Fall 2025", "Spring 2026"]);
  });

  it("flattens the per-course terms[] so every enrolled term surfaces (#449 fix)", () => {
    // A course collapsed across enrollments carries all its terms; the
    // singular `term` is only the most-recent representative.
    const cs101 = { term: "Spring 2026", terms: ["Fall 2025", "Spring 2026"] };
    const bio110 = { term: "Fall 2025", terms: ["Fall 2025"] };
    expect(distinctTerms([cs101, bio110])).toEqual(["Fall 2025", "Spring 2026"]);
  });
});

describe("courseInTerm", () => {
  const cs101 = { term: "Spring 2026", terms: ["Fall 2025", "Spring 2026"] };

  it("empty activeSemester (All semesters) matches every course", () => {
    expect(courseInTerm(cs101, "")).toBe(true);
  });

  it("matches by term MEMBERSHIP, not just the representative term (regression: #462 review)", () => {
    // The bug: filtering by the singular `term` ("Spring 2026") dropped a
    // Fall-2025-enrolled course from the Fall 2025 tab.
    expect(courseInTerm(cs101, "Fall 2025")).toBe(true);
    expect(courseInTerm(cs101, "Spring 2026")).toBe(true);
    expect(courseInTerm(cs101, "Summer 2026")).toBe(false);
  });

  it("falls back to the singular term for payloads without terms[]", () => {
    expect(courseInTerm({ term: "Fall 2025" }, "Fall 2025")).toBe(true);
    expect(courseInTerm({ term: "Fall 2025" }, "Spring 2026")).toBe(false);
  });
});

describe("judgeStoredSemester (rollover)", () => {
  const term = (id: string, label: string, start: string, end: string, sort_key: number) => ({
    id, label, term: label.split(" ")[0], year: Number(label.split(" ")[1]), start_date: start, end_date: end, sort_key,
  });
  const FALL = term("fall-2026", "Fall 2026", "2026-08-24", "2027-01-03", 20263);
  const SPRING = term("spring-2027", "Spring 2027", "2027-01-19", "2027-05-16", 20271);
  // January 2027: Fall 2026 is over, Spring 2027 is current and the enroll term.
  const after: SemestersResponse = {
    semesters: [SPRING, FALL],
    current_term_id: "spring-2027",
    enroll_term_id: "spring-2027",
  };
  const JAN = "2027-01-25";

  it("resets a term stored while it was running once it has ended", () => {
    expect(judgeStoredSemester("Fall 2026", "fall-2026", after, JAN)).toBe("reset");
  });

  it("resets a legacy plain value (no epoch) whose term has ended", () => {
    expect(judgeStoredSemester("Fall 2026", null, after, JAN)).toBe("reset");
  });

  it("keeps a past term picked after the rollover", () => {
    expect(judgeStoredSemester("Fall 2026", "spring-2027", after, JAN)).toBe("keep");
  });

  it("keeps a term that has not ended, whatever its epoch", () => {
    expect(judgeStoredSemester("Spring 2027", null, after, JAN)).toBe("keep");
    expect(judgeStoredSemester("Spring 2027", "fall-2026", after, JAN)).toBe("keep");
  });

  it("stamps a choice made before the term list loaded instead of resetting it", () => {
    expect(judgeStoredSemester("Fall 2026", ACTIVE_SEMESTER_EPOCH_PENDING, after, JAN)).toBe("stamp");
  });

  it("keeps everything it cannot judge: All semesters, no term list, an unknown label", () => {
    expect(judgeStoredSemester("", null, after, JAN)).toBe("keep");
    expect(judgeStoredSemester("Fall 2026", null, null, JAN)).toBe("keep");
    expect(judgeStoredSemester("Fall 2026", null, { semesters: [] }, JAN)).toBe("keep");
    expect(judgeStoredSemester("Summer 2019", null, after, JAN)).toBe("keep");
  });

  it("an older backend without enroll_term_id falls back to the current term", () => {
    const older: SemestersResponse = { semesters: [SPRING, FALL], current_term_id: "spring-2027" };
    expect(judgeStoredSemester("Fall 2026", "fall-2026", older, JAN)).toBe("reset");
    expect(judgeStoredSemester("Fall 2026", "spring-2027", older, JAN)).toBe("keep");
  });

  it("between terms the enroll term is the epoch: a term that just ended resets, a pick made in the gap holds", () => {
    // 2027-01-10: Fall ended on the 3rd, Spring starts on the 19th. The server
    // still calls Fall current but enrolls into Spring.
    const gap: SemestersResponse = {
      semesters: [SPRING, FALL],
      current_term_id: "fall-2026",
      enroll_term_id: "spring-2027",
    };
    expect(judgeStoredSemester("Fall 2026", "fall-2026", gap, "2027-01-10")).toBe("reset");
    expect(judgeStoredSemester("Fall 2026", "spring-2027", gap, "2027-01-10")).toBe("keep");
    expect(judgeStoredSemester("Fall 2026", "spring-2027", after, JAN)).toBe("keep");
  });
});
