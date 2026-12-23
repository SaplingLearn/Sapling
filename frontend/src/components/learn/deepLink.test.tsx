// @vitest-environment jsdom
/**
 * The Learn deep links (learn/deepLink.ts), and `?milestone=` (the calendar's
 * Prepare): with `course`, it opens that exam's milestone page in the Tutor,
 * once, when the course is one of the student's.
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { hasDeepLink, readDeepLink, useCourseLink, useMilestoneLink, useNewPlanLink } from "./deepLink";
import { tutorCourseHref, tutorNewPlanHref } from "@/lib/returnTarget";

const params = (q: string) => new URLSearchParams(q);

describe("deep links", () => {
  it("reads milestone beside course, and counts it as a deep link", () => {
    const d = readDeepLink(params("course=cs&milestone=mid2"));
    expect(d.course).toBe("cs");
    expect(d.milestone).toBe("mid2");
    expect(hasDeepLink(d)).toBe(true);
    expect(hasDeepLink(readDeepLink(params("")))).toBe(false);
  });

  it("opens the milestone once its course is the student's, and only once", () => {
    const show = vi.fn();
    const d = readDeepLink(params("course=cs&milestone=mid2"));
    const { rerender } = renderHook(({ courses }) => useMilestoneLink(d, courses, show), { initialProps: { courses: null as { course_id: string }[] | null } });
    expect(show).not.toHaveBeenCalled();
    rerender({ courses: [{ course_id: "ma" }] });
    expect(show).not.toHaveBeenCalled();
    rerender({ courses: [{ course_id: "ma" }, { course_id: "cs" }] });
    expect(show).toHaveBeenCalledWith("cs", "mid2");
    rerender({ courses: [{ course_id: "cs" }] });
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("a milestone without a course opens nothing", () => {
    const show = vi.fn();
    renderHook(() => useMilestoneLink(readDeepLink(params("milestone=mid2")), [{ course_id: "cs" }], show));
    expect(show).not.toHaveBeenCalled();
  });

  it("opens a course's page from the way back to it (`view=course`), once, when the course is theirs", () => {
    const show = vi.fn();
    const d = readDeepLink(params(tutorCourseHref("cs").split("?")[1]));
    expect([d.course, d.view, hasDeepLink(d)]).toEqual(["cs", "course", true]);
    const { rerender } = renderHook(({ courses }) => useCourseLink(d, courses, show), { initialProps: { courses: [{ course_id: "ma" }] } });
    expect(show).not.toHaveBeenCalled();
    rerender({ courses: [{ course_id: "cs" }] });
    rerender({ courses: [{ course_id: "cs" }, { course_id: "ma" }] });
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith("cs");
    // a course alone picks the course and stays on the home
    const home = vi.fn();
    renderHook(() => useCourseLink(readDeepLink(params("course=cs")), [{ course_id: "cs" }], home));
    expect(home).not.toHaveBeenCalled();
  });

  it("opens New plan for a course (`view=new-plan`), once, when the course is theirs; not the course page", () => {
    const show = vi.fn();
    const page = vi.fn();
    const d = readDeepLink(params(tutorNewPlanHref("cs").split("?")[1]));
    expect([d.course, d.view, hasDeepLink(d)]).toEqual(["cs", "new-plan", true]);
    const { rerender } = renderHook(({ courses }) => {
      useNewPlanLink(d, courses, show);
      useCourseLink(d, courses, page);
    }, { initialProps: { courses: null as { course_id: string }[] | null } });
    expect(show).not.toHaveBeenCalled();
    rerender({ courses: [{ course_id: "cs" }] });
    rerender({ courses: [{ course_id: "cs" }, { course_id: "ma" }] });
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith("cs");
    expect(page).not.toHaveBeenCalled();
  });
});
