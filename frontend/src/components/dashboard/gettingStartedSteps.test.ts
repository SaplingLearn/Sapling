import { describe, expect, it } from "vitest";
import {
  EMPTY_MEMORY, cardShows, gettingStartedSteps, isNewStudent, memoryKey, nextStep, parseMemory,
  type StepFacts,
} from "./gettingStartedSteps";

/** Straight out of setup, courses chosen there. */
const FRESH: StepFacts = { courses: 2, documents: 0, sessions: 0, quizzes: 0, calendarSeen: false };
const nothingHidden = () => false;
const ids = (facts: StepFacts, isHidden: (path: string) => boolean = nothingHidden) =>
  gettingStartedSteps(facts, isHidden).map(s => s.id);

describe("gettingStartedSteps", () => {
  it("lists the four stops in order, ticked from the student's data", () => {
    const steps = gettingStartedSteps({ ...FRESH, documents: 1 }, nothingHidden);
    expect(steps.map(s => [s.id, s.done])).toEqual([
      ["file", true], ["tutor", false], ["study", false], ["deadlines", false],
    ]);
    expect(nextStep(steps)?.id).toBe("tutor");
  });

  it("lists the courses first, only while there are none", () => {
    const later = gettingStartedSteps({ ...FRESH, courses: 0 }, nothingHidden);
    expect(later.map(s => [s.id, s.done])).toEqual([
      ["courses", false], ["file", false], ["tutor", false], ["study", false], ["deadlines", false],
    ]);
    expect(nextStep(later)?.id).toBe("courses");
    // Once they are in the step is gone: not listed, and not counted as done.
    expect(ids({ ...FRESH, courses: 1 })).toEqual(["file", "tutor", "study", "deadlines"]);
    expect(gettingStartedSteps({ ...FRESH, courses: 1 }, nothingHidden).filter(s => s.done)).toEqual([]);
  });

  it("leaves out a hidden feature's step; the courses are offered whatever is hidden", () => {
    const hidden = (path: string) => path === "/study" || path === "/calendar";
    expect(ids(FRESH, hidden)).toEqual(["file", "tutor"]);
    expect(ids({ ...FRESH, courses: 0 }, () => true)).toEqual(["courses"]);
    expect(ids(FRESH, () => true)).toEqual([]);
  });

  it("the Study step is hidden with Study, and with Quiz, whose finished attempt is its tick", () => {
    expect(ids(FRESH, path => path === "/study")).not.toContain("study");
    expect(ids(FRESH, path => path === "/quiz")).not.toContain("study");
    expect(ids(FRESH)).toContain("study");
  });

  it("never guesses: a step whose fact is unknown is left out", () => {
    expect(ids({ ...FRESH, documents: null, quizzes: null })).toEqual(["tutor", "deadlines"]);
    expect(ids({ ...FRESH, courses: null })).toEqual(["file", "tutor", "study", "deadlines"]);
  });

  it("ticks Study on a finished quiz", () => {
    const study = (quizzes: number) =>
      gettingStartedSteps({ ...FRESH, quizzes }, nothingHidden).find(s => s.id === "study")!;
    expect(study(0).done).toBe(false);
    expect(study(1).done).toBe(true);
    expect(study(1)).toMatchObject({
      title: "Practice in Study",
      body: "Pick a course and practice with a quiz, flashcards or a study guide.",
      cta: "Open Study",
      href: "/study",
      doneLine: "First quiz done. Your results shape what comes next.",
    });
  });

  it("ticks the deadlines on the student having opened the Calendar from here, whatever is on it", () => {
    const deadlines = (calendarSeen: boolean) =>
      gettingStartedSteps({ ...FRESH, calendarSeen }, nothingHidden).find(s => s.id === "deadlines")!;
    expect(deadlines(false).done).toBe(false);
    expect(deadlines(true).done).toBe(true);
    expect(deadlines(true)).toMatchObject({
      title: "Check your deadlines",
      body: "See your due dates in one place, and sync them with Google Calendar.",
      cta: "Open Calendar",
      href: "/calendar",
      doneLine: "You've seen your calendar.",
    });
  });

  it("has no next step once everything is done", () => {
    const steps = gettingStartedSteps(
      { courses: 1, documents: 2, sessions: 1, quizzes: 1, calendarSeen: true },
      nothingHidden,
    );
    expect(steps.map(s => s.id)).toEqual(["file", "tutor", "study", "deadlines"]);
    expect(steps.every(s => s.done)).toBe(true);
    expect(nextStep(steps)).toBeNull();
  });

  it("the courses step opens the dashboard's dialog; the others go to their page", () => {
    const steps = gettingStartedSteps({ ...FRESH, courses: 0 }, nothingHidden);
    expect(steps.find(s => s.id === "courses")?.href).toBeNull();
    expect(steps.filter(s => s.id !== "courses").map(s => s.href)).toEqual(["/library", "/learn", "/study", "/calendar"]);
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
    expect(parseMemory(JSON.stringify({ started: true, closed: false, celebrated: ["file", "quiz", 3] }))).toEqual({
      started: true, closed: false, celebrated: ["file"], calendarSeen: false,
    });
    expect(parseMemory(JSON.stringify({ started: true, calendarSeen: true })).calendarSeen).toBe(true);
    expect(parseMemory(JSON.stringify({ started: true, calendarSeen: "yes" })).calendarSeen).toBe(false);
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
