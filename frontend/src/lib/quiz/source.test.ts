import { describe, expect, it } from "vitest";
import { readEntry } from "@/lib/quizV2/entry";
import { buildQuizHref, isSafeReturnPath } from "./source";

/** What the quiz screen reads off a built link. */
function read(href: string) {
  return readEntry(new URLSearchParams(href.slice(href.indexOf("?"))));
}

describe("isSafeReturnPath", () => {
  it("accepts a same-origin path", () => {
    expect(isSafeReturnPath("/tree")).toBe(true);
    expect(isSafeReturnPath("/tree?node=abc#x")).toBe(true);
  });

  it("rejects anything that could leave the origin", () => {
    expect(isSafeReturnPath("https://evil.com")).toBe(false);
    expect(isSafeReturnPath("//evil.com")).toBe(false);
    expect(isSafeReturnPath("/\\evil.com")).toBe(false);
    expect(isSafeReturnPath("javascript:alert(1)")).toBe(false);
    expect(isSafeReturnPath("tree")).toBe(false);
    expect(isSafeReturnPath("")).toBe(false);
    expect(isSafeReturnPath(null)).toBe(false);
    expect(isSafeReturnPath(undefined)).toBe(false);
  });

  it("rejects control characters that could hide the rest of the string", () => {
    expect(isSafeReturnPath("/tree\nhttps://evil.com")).toBe(false);
    expect(isSafeReturnPath("/tree\u0000")).toBe(false);
  });
});

describe("buildQuizHref", () => {
  it("builds the tree concept link from §6", () => {
    expect(
      buildQuizHref(
        { concept: "node-1" },
        { kind: "tree", returnTo: "/tree?node=node-1", conceptId: "node-1" },
      ),
    ).toBe("/quiz?concept=node-1&from=tree&return=%2Ftree%3Fnode%3Dnode-1");
  });

  it("builds the course link from a subject root", () => {
    expect(buildQuizHref({ course: "course-9" }, { kind: "tree", returnTo: "/tree" }))
      .toBe("/quiz?course=course-9&from=tree&return=%2Ftree");
  });

  it("prefers the concept when both are named", () => {
    expect(buildQuizHref({ concept: "n1", course: "c1" }, { kind: "link" }))
      .toBe("/quiz?concept=n1&from=link");
  });

  it("builds the notetaker link, note id included", () => {
    expect(
      buildQuizHref(
        { concept: "c1" },
        { kind: "notes", returnTo: "/notetaker?note=n7", noteId: "n7" },
      ),
    ).toBe("/quiz?concept=c1&from=notes&return=%2Fnotetaker%3Fnote%3Dn7&note=n7");
  });

  it("refuses to encode an off-origin return", () => {
    const href = buildQuizHref({ concept: "c1" }, { kind: "tree", returnTo: "https://evil.com" });
    expect(href).toBe("/quiz?concept=c1&from=tree");
  });

  it("is read back by the quiz screen", () => {
    const entry = read(buildQuizHref({ concept: "n1" }, { kind: "link", returnTo: "/study?course=c1" }));
    expect(entry.concepts).toEqual(["n1"]);
    expect(entry.back?.href).toBe("/study?course=c1");
    expect(entry.start).toBe(false);
    expect(entry.reviews).toBe(false);
  });
});

describe("the start marker", () => {
  it("is written only when asked for, after the source", () => {
    expect(buildQuizHref({ concept: "n1" }, { kind: "link", returnTo: "/study" }, { start: true }))
      .toBe("/quiz?concept=n1&from=link&return=%2Fstudy&start=1");
    expect(buildQuizHref({ concept: "n1" }, { kind: "link" })).toBe("/quiz?concept=n1&from=link");
  });

  it("is read back by the quiz screen", () => {
    expect(read(buildQuizHref({ course: "c1" }, { kind: "link" }, { start: true })).start).toBe(true);
  });
});

describe("the Quick Reviews marker", () => {
  it("opens Quick Reviews for the course, with no start", () => {
    const href = buildQuizHref({ course: "c1" }, { kind: "link", returnTo: "/study?course=c1" }, { reviews: true });
    expect(href).toBe("/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1&reviews=1");
    const entry = read(href);
    expect(entry.reviews).toBe(true);
    expect(entry.courseId).toBe("c1");
    expect(entry.start).toBe(false);
  });
});
