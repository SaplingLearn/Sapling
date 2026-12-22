/**
 * Which guide is the one made for a scope, and where the student is in it.
 */
import { describe, expect, it } from "vitest";

import { existingGuideText } from "./ExistingGuideBanner";
import { guideFor, isGuideFor, readingSpot, spotText } from "./guideMatch";
import { guide } from "./testKit";

const bars = (...read: boolean[]) => read.map((r, i) => ({ title: `S${i}`, tier: "learning" as const, weight: 10, read: r }));

describe("isGuideFor", () => {
  it("matches an exam guide by scope_id when it has one", () => {
    const g = guide({ scope_id: "e1", scope_label: "Midterm 2" });
    expect(isGuideFor(g, "c1", { id: "e1", title: "Anything" })).toBe(true);
    expect(isGuideFor(g, "c1", { id: "e2", title: "Midterm 2" })).toBe(false);
    expect(isGuideFor(g, "c2", { id: "e1", title: "Midterm 2" })).toBe(false);
  });

  it("falls back to the label when the list has no scope_id", () => {
    const g = guide({ scope_label: " midterm 2 " });
    expect(g.scope_id).toBeUndefined();
    expect(isGuideFor(g, "c1", { id: "e1", title: "Midterm 2" })).toBe(true);
    expect(isGuideFor({ ...g, scope_id: null }, "c1", { id: "e1", title: "Midterm 2" })).toBe(true);
    expect(isGuideFor(g, "c1", { id: "e1", title: "Final" })).toBe(false);
  });

  it("the whole course is a course guide, and only that", () => {
    const course = guide({ scope_kind: "course", scope_label: "Whole course", scope_id: null });
    expect(isGuideFor(course, "c1", { id: null, title: "" })).toBe(true);
    expect(isGuideFor(guide(), "c1", { id: null, title: "" })).toBe(false);
    // a guide on one topic (the Tutor's) is not the whole course's
    const topic = guide({ scope_kind: "course", scope_label: "Recursion", scope_id: null });
    expect(isGuideFor(topic, "c1", { id: null, title: "" })).toBe(false);
    expect(isGuideFor(course, "c1", { id: "e1", title: "Whole course" })).toBe(false);
  });
});

describe("guideFor", () => {
  it("is the newest guide for the scope", () => {
    const old = guide({ id: "old", scope_id: "e1", generated_at: "2026-11-01T00:00:00Z" });
    const fresh = guide({ id: "new", scope_id: "e1", generated_at: "2026-11-09T00:00:00Z" });
    expect(guideFor([old, fresh], "c1", { id: "e1", title: "" })?.id).toBe("new");
    expect(guideFor([old], "c1", { id: "e9", title: "" })).toBeNull();
  });
});

describe("readingSpot", () => {
  it("is the first section not read, the count read, and the total", () => {
    expect(readingSpot({ bars: bars(true, false, true) })).toEqual({ done: 2, total: 3, next: 1 });
    expect(readingSpot({ bars: bars(true, true) })).toEqual({ done: 2, total: 2, next: null });
    expect(readingSpot({ bars: [] })).toEqual({ done: 0, total: 0, next: null });
    expect(spotText(readingSpot({ bars: bars(true, false, false) }))).toBe("section 2 of 3");
    expect(spotText(readingSpot({ bars: bars(true) }))).toBe("every section read");
    expect(spotText(readingSpot({ bars: [] }))).toBe("");
  });
});

describe("the existing-guide banner's sentence", () => {
  it("names the guide and where the student is, its state and the lectures added since", () => {
    expect(existingGuideText(guide({ bars: bars(true, false, false) }))).toBe("You have a Midterm 2 guide, at section 2 of 3.");
    expect(existingGuideText(guide({ scope_label: "Exam 3", bars: [] }))).toBe("You have an Exam 3 guide.");
    expect(existingGuideText(guide({ scope_kind: "course", scope_label: "Whole course" }))).toBe("You have a guide for the whole course, at section 1 of 3.");
    expect(existingGuideText(guide({ status: "generating" }))).toBe("You have a Midterm 2 guide that is not finished.");
    expect(existingGuideText(guide({ status: "failed", new_materials: 2 }))).toBe("You have a Midterm 2 guide that could not finish. 2 new lectures since it was made.");
  });
});
