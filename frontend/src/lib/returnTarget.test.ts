/**
 * The way back to the Tutor (lib/returnTarget.ts): every "Open in …" carries
 * `?return=` the exact place it was opened from, and only a same-origin path
 * is ever honoured.
 */
import { describe, expect, it } from "vitest";
import { readReturn, returnBack, tutorCourseHref, tutorHomeHref, tutorNewPlanHref, tutorSessionHref, withReturn } from "./returnTarget";

const params = (q: string) => new URLSearchParams(q);

describe("the Tutor's places", () => {
  it("names a session, a course page and the home exactly", () => {
    expect(tutorSessionHref("s 1")).toBe("/learn?resume=s+1");
    expect(tutorCourseHref("cs")).toBe("/learn?course=cs&view=course");
    expect([tutorHomeHref("cs"), tutorHomeHref(null)]).toEqual(["/learn?course=cs", "/learn"]);
  });

  it("names New plan for a course, with an exam picked or nothing picked", () => {
    expect(tutorNewPlanHref("cs", "mid 1")).toBe("/learn?course=cs&milestone=mid+1");
    expect([tutorNewPlanHref("cs"), tutorNewPlanHref("cs", " ")]).toEqual([
      "/learn?course=cs&view=new-plan", "/learn?course=cs&view=new-plan",
    ]);
  });
});

describe("withReturn", () => {
  it("adds the place to a link, beside its own query and before its hash", () => {
    expect(withReturn("/library", "/learn?resume=s1")).toBe("/library?return=%2Flearn%3Fresume%3Ds1");
    expect(withReturn("/flashcards?course=cs", "/learn")).toBe("/flashcards?course=cs&return=%2Flearn");
    expect(withReturn("/study/guide/g1#s2", "/learn")).toBe("/study/guide/g1?return=%2Flearn#s2");
  });

  it("leaves the link alone for no place, or one that is not a path on this site", () => {
    for (const to of [null, undefined, "", "https://evil.example", "//evil.example/x", "/\\evil.example", "learn"]) {
      expect(withReturn("/library", to)).toBe("/library");
    }
  });
});

describe("readReturn and returnBack", () => {
  it("reads a safe path and refuses anything else", () => {
    expect(readReturn(params("return=%2Flearn%3Fresume%3Ds1"))).toBe("/learn?resume=s1");
    expect(readReturn(params("return=https%3A%2F%2Fevil.example"))).toBeNull();
    expect(readReturn(params("return=%2F%2Fevil.example"))).toBeNull();
    expect(readReturn(params(""))).toBeNull();
    expect(readReturn(null)).toBeNull();
  });

  it("says where it goes back to", () => {
    expect(returnBack("/learn?course=cs&view=course")).toEqual({ href: "/learn?course=cs&view=course", label: "Tutor" });
    expect(returnBack("/study?course=cs").label).toBe("Study");
    expect(returnBack("/somewhere").label).toBe("Back");
  });
});
