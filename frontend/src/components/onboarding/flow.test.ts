/**
 * The flow's two shapes: the classic one (every screen, seven chapters) and
 * the guided one (flag `guided_onboarding`), which leaves out the "Get to
 * know Sapling" chapter and keeps every other screen's number.
 */
import { describe, expect, it } from "vitest";
import { advance, EMPTY_DRAFT } from "./draft";
import { CHAPTERS, LAST, SCREENS, chaptersOf, inFlow, screenIndex, stepFrom } from "./flow";

const screensOf = (guided: boolean) => SCREENS.filter((_, i) => inFlow(i, guided)).map(s => s.id);

/** Every screen from the first, as Next walks them. */
function walk(guided: boolean) {
  const seen = [0];
  while (seen[seen.length - 1] !== LAST) seen.push(stepFrom(seen[seen.length - 1], 1, guided));
  return seen.map(i => SCREENS[i].id);
}

describe("the classic flow", () => {
  it("is every screen, over all seven chapters", () => {
    expect(screensOf(false)).toEqual(SCREENS.map(s => s.id));
    expect(walk(false)).toEqual(SCREENS.map(s => s.id));
    expect(chaptersOf(false)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("steps one screen at a time, and stops at either end", () => {
    expect(stepFrom(screenIndex("courses"), 1, false)).toBe(screenIndex("tour"));
    expect(stepFrom(screenIndex("terms"), -1, false)).toBe(screenIndex("features"));
    expect(stepFrom(0, -1, false)).toBe(0);
    expect(stepFrom(LAST, 1, false)).toBe(LAST);
  });
});

describe("the guided flow", () => {
  it("has no explainer screens: name to connect in eight", () => {
    const screens = ["name", "birthday", "school", "studies", "courses", "terms", "privacy", "connect"];
    expect(screensOf(true)).toEqual(screens);
    expect(walk(true)).toEqual(screens);
  });

  it("has one chapter fewer", () => {
    expect(chaptersOf(true).map(ch => CHAPTERS[ch])).toEqual([
      "About you", "Your school", "Your studies", "Your courses", "Terms", "Connect your accounts",
    ]);
  });

  it("goes from the courses to the terms and back", () => {
    expect(stepFrom(screenIndex("courses"), 1, true)).toBe(screenIndex("terms"));
    expect(stepFrom(screenIndex("terms"), -1, true)).toBe(screenIndex("courses"));
  });

  it("marks only the chapters it passes through finished", () => {
    const atCourses = { ...EMPTY_DRAFT, screen: screenIndex("courses"), done: [0, 1, 2] };
    expect(advance(atCourses, true)).toMatchObject({ screen: screenIndex("terms"), done: [0, 1, 2, 3] });
    expect(advance(atCourses)).toMatchObject({ screen: screenIndex("tour"), done: [0, 1, 2, 3] });
  });
});
