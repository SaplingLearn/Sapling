/**
 * Why the learner model proposes a concept (learning-loop spec §13 A143), in
 * a student's words.
 */
import { describe, expect, it } from "vitest";
import { planReasonCopy } from "./proposals";

describe("the plan's words", () => {
  it("says why, in a student's words", () => {
    expect(planReasonCopy("due")).toMatch(/^Due for review/);
    expect(planReasonCopy("misconception")).toMatch(/mixed this one up before/);
    expect(planReasonCopy("ready")).toMatch(/^Ready to learn/);
  });

  it("promises no check of the misconception the round may not target (#866 K43)", () => {
    // The quiz targets a held misconception only with the server-only
    // quiz_planned_questions on, in a multiple-choice or mixed round, and only
    // when the writer tags a distractor that passes the checks: the card cannot
    // know, so it says why the concept is proposed and promises nothing more.
    expect(planReasonCopy("misconception")).toBe("You've mixed this one up before — worth practicing again.");
    expect(planReasonCopy("misconception")).not.toMatch(/checks?|this round/i);
  });
});
