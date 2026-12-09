import { describe, expect, it } from "vitest";
import {
  EMPTY_MEMORY, cardShows, gettingStartedSteps, isNewStudent, memoryKey, nextStep, parseMemory,
  type StepFacts,
} from "./gettingStartedSteps";

const FRESH: StepFacts = { courses: 2, documents: 0, sessions: 0, quizzes: 0, calendarConnected: false, deadlines: 0 };
const nothingHidden = () => false;

describe("gettingStartedSteps", () => {
  it("lists the loop in order, ticked from the student's data", () => {
    const steps = gettingStartedSteps({ ...FRESH, documents: 1 }, nothingHidden);
    expect(steps.map(s => [s.id, s.done])).toEqual([
      ["courses", true], ["file", true], ["tutor", false], ["quiz", false], ["deadlines", false],
    ]);
    expect(nextStep(steps)?.id).toBe("tutor");
  });

  it("leaves out a hidden feature's step; courses are always offered", () => {
    const hidden = (path: string) => path === "/quiz" || path === "/calendar";
    expect(gettingStartedSteps(FRESH, hidden).map(s => s.id)).toEqual(["courses", "file", "tutor"]);
    const all = () => true;
    expect(gettingStartedSteps(FRESH, all).map(s => s.id)).toEqual(["courses"]);
  });

  it("never guesses: a step whose fact is unknown is left out", () => {
    const steps = gettingStartedSteps({ ...FRESH, documents: null, quizzes: null }, nothingHidden);
    expect(steps.map(s => s.id)).toEqual(["courses", "tutor", "deadlines"]);
  });

  it("counts deadlines in either way: a connected calendar, or deadlines listed", () => {
    const deadlines = (f: Partial<StepFacts>) =>
      gettingStartedSteps({ ...FRESH, ...f }, nothingHidden).find(s => s.id === "deadlines");
    expect(deadlines({ calendarConnected: true })?.done).toBe(true);
    expect(deadlines({ deadlines: 3 })?.done).toBe(true);
    expect(deadlines({ deadlines: 3, calendarConnected: null })?.done).toBe(true);
    expect(deadlines({ calendarConnected: null })).toBeUndefined();
    expect(deadlines({})?.done).toBe(false);
  });

  it("has no next step once everything is done", () => {
    const steps = gettingStartedSteps(
      { courses: 1, documents: 2, sessions: 1, quizzes: 1, calendarConnected: true, deadlines: 0 },
      nothingHidden,
    );
    expect(steps.every(s => s.done)).toBe(true);
    expect(nextStep(steps)).toBeNull();
  });

  it("the courses step opens the dashboard's dialog; the others go to their page", () => {
    const steps = gettingStartedSteps(FRESH, nothingHidden);
    expect(steps.find(s => s.id === "courses")?.href).toBeNull();
    expect(steps.filter(s => s.id !== "courses").map(s => s.href)).toEqual(["/library", "/learn", "/quiz", "/calendar"]);
  });
});

describe("isNewStudent", () => {
  it("is a student with no tutor session and no finished quiz; a file doesn't count against it", () => {
    expect(isNewStudent({ sessions: 0, quizzes: 0 })).toBe(true);
    expect(isNewStudent({ sessions: 1, quizzes: 0 })).toBe(false);
    expect(isNewStudent({ sessions: 0, quizzes: 2 })).toBe(false);
  });

  it("is unknown until both are known", () => {
    expect(isNewStudent({ sessions: null, quizzes: 0 })).toBeNull();
    expect(isNewStudent({ sessions: 0, quizzes: null })).toBeNull();
  });
});

describe("the card's memory", () => {
  it("is per student", () => {
    expect(memoryKey("user_1")).toBe("sapling.getting-started.v1:user_1");
  });

  it("reads back what was stored, and drops what it doesn't know", () => {
    expect(parseMemory(JSON.stringify({ started: true, closed: false, celebrated: ["file", "nope", 3] }))).toEqual({
      started: true, closed: false, celebrated: ["file"],
    });
  });

  it("falls back to empty on nothing or junk", () => {
    expect(parseMemory(null)).toEqual(EMPTY_MEMORY);
    expect(parseMemory("{not json")).toEqual(EMPTY_MEMORY);
    expect(parseMemory(JSON.stringify({ started: "yes" }))).toEqual(EMPTY_MEMORY);
  });

  it("shows once started, until closed, while there are steps", () => {
    const steps = gettingStartedSteps(FRESH, nothingHidden);
    expect(cardShows({ ...EMPTY_MEMORY, started: true }, steps)).toBe(true);
    expect(cardShows(EMPTY_MEMORY, steps)).toBe(false);
    expect(cardShows({ ...EMPTY_MEMORY, started: true, closed: true }, steps)).toBe(false);
    expect(cardShows({ ...EMPTY_MEMORY, started: true }, [])).toBe(false);
  });
});
