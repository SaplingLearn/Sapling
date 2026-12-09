/**
 * What a daily goal comes to over a week: plain arithmetic, said plainly.
 */
import { describe, expect, it } from "vitest";
import { GOAL_OPTIONS, asksGoal, formatWeekly, weeklyLine } from "./goal";
import { PRESETS } from "@/components/study/dailyGoalModel";

describe("formatWeekly", () => {
  it("says minutes under an hour, rounded to five", () => {
    expect(formatWeekly(45)).toBe("45 minutes");
    expect(formatWeekly(52)).toBe("50 minutes");
    expect(formatWeekly(1)).toBe("5 minutes");
  });

  it("says hours and minutes above that", () => {
    expect(formatWeekly(60)).toBe("1 hour");
    expect(formatWeekly(105)).toBe("1 hour 45 minutes");
    expect(formatWeekly(210)).toBe("3 hours 30 minutes");
    expect(formatWeekly(420)).toBe("7 hours");
  });
});

describe("weeklyLine", () => {
  it("splits the week across several courses", () => {
    expect(weeklyLine(30, ["CS 111", "MA 123"])).toBe("That's about 1 hour 45 minutes a week for each of your 2 courses.");
  });

  it("names the one course", () => {
    expect(weeklyLine(15, ["CS 111"])).toBe("That's about 1 hour 45 minutes a week on CS 111.");
  });

  it("says the total with no course", () => {
    expect(weeklyLine(60, [])).toBe("That's about 7 hours of study a week.");
  });
});

describe("GOAL_OPTIONS", () => {
  it("are the Study hub's presets, so none shows there as custom", () => {
    expect(GOAL_OPTIONS.map(o => o.minutes)).toEqual([15, 30, 45, 60]);
    for (const o of GOAL_OPTIONS) expect(PRESETS).toContain(o.minutes);
  });

  it("are all inside what the daily-goal API takes (5..600)", () => {
    for (const o of GOAL_OPTIONS) {
      expect(o.minutes).toBeGreaterThanOrEqual(5);
      expect(o.minutes).toBeLessThanOrEqual(600);
    }
  });
});

describe("asksGoal", () => {
  it("asks only in the guided flow, once the flags are in, with Study shown", () => {
    expect(asksGoal(false, {})).toBe(false);
    expect(asksGoal(true, null)).toBe(false);
    expect(asksGoal(true, {})).toBe(true);
    expect(asksGoal(true, { hide_study: "on" })).toBe(false);
  });
});
