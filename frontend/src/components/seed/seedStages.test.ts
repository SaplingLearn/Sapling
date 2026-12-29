import { describe, expect, it } from "vitest";
import { SEED_STAGES, formatElapsed, optimisticStage, stageStatuses } from "./seedStages";

const statuses = (...a: Parameters<typeof stageStatuses>) => stageStatuses(...a).map((s) => `${s.key}:${s.status}`);

describe("SEED_STAGES", () => {
  it("is the backend's STAGES twin: keys, order and labels", () => {
    // backend/services/account_seed/stages.py::STAGES
    expect(SEED_STAGES.map((s) => [s.key, s.label])).toEqual([
      ["prepare", "Checking the account"],
      ["wipe", "Clearing old study data"],
      ["courses", "Enrolling in courses"],
      ["coursework", "Writing materials and coursework"],
      ["study", "Writing quizzes, flashcards, guides and tutor history"],
      ["finish", "Finishing up"],
    ]);
  });
});

describe("stageStatuses", () => {
  it("has everything to do before a run starts", () => {
    expect(stageStatuses(null).every((s) => s.status === "todo")).toBe(true);
    expect(stageStatuses("nonsense").every((s) => s.status === "todo")).toBe(true);
  });

  it("marks the stages before the current one done and the rest to do", () => {
    expect(statuses("courses")).toEqual([
      "prepare:done", "wipe:done", "courses:current", "coursework:todo", "study:todo", "finish:todo",
    ]);
  });

  it("skips wipe when the run has nothing to clear", () => {
    expect(statuses("coursework", { skipWipe: true })).toEqual([
      "prepare:done", "wipe:skipped", "courses:done", "coursework:current", "study:todo", "finish:todo",
    ]);
  });

  it("marks every stage done once the run finished", () => {
    expect(statuses("study", { done: true }).every((s) => s.endsWith(":done"))).toBe(true);
    expect(statuses(null, { done: true, skipWipe: true })).toContain("wipe:skipped");
  });

  it("marks the stage a run stopped at failed, or the first when none was reported", () => {
    expect(statuses("study", { failed: true })).toEqual([
      "prepare:done", "wipe:done", "courses:done", "coursework:done", "study:failed", "finish:todo",
    ]);
    expect(statuses(null, { failed: true })[0]).toBe("prepare:failed");
  });
});

describe("optimisticStage", () => {
  it("walks the timetable and holds on the last writing stage, never guessing finish", () => {
    expect(optimisticStage(0)).toBe("prepare");
    expect(optimisticStage(1000)).toBe("wipe");
    expect(optimisticStage(3000)).toBe("courses");
    expect(optimisticStage(5000)).toBe("coursework");
    expect(optimisticStage(9000)).toBe("study");
    expect(optimisticStage(10 * 60_000)).toBe("study");
  });
});

describe("formatElapsed", () => {
  it("reads as m:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(7_400)).toBe("0:07");
    expect(formatElapsed(75_000)).toBe("1:15");
    expect(formatElapsed(-5)).toBe("0:00");
  });
});
