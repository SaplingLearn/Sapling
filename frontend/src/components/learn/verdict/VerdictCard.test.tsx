// @vitest-environment jsdom
/**
 * The verdict row at the foot of an answered check (design: Chat.dc.html
 * "Answer marked correct", "Half credit", "Not quite"): the title as a chip,
 * the concept's skill in one line, and at most one muted line.
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { LoopLearnerState } from "@/lib/api";
import { VERDICT_V2_COPY, VerdictCard, creditLine, skillChangeLine, verdictTitle } from "./VerdictCard";

afterEach(cleanup);

const ls = (p_known: number, measured?: false): LoopLearnerState =>
  ({ node_id: "n1", p_known, band: p_known < 0.3 ? "novice" : p_known < 0.8 ? "develop" : "profic", ...(measured === false ? { measured } : {}) });

describe("what the verdict says", () => {
  it("titles: Correct, Correct, half credit (a hint), part credit (anything else), Not quite", () => {
    expect(verdictTitle("correct", "full")).toBe("Correct");
    expect(verdictTitle("correct", "partial", ["hint"])).toBe("Correct, half credit");
    expect(verdictTitle("correct", "partial", ["recheck"])).toBe("Correct, part credit");
    expect(verdictTitle("correct", "none")).toBe("Correct");
    expect(verdictTitle("not_yet")).toBe("Not quite");
    expect(verdictTitle("idk")).toBe("Not quite");
  });

  it("one credit line, only when credit was reduced", () => {
    expect(creditLine("full", [], "Loops")).toBeNull();
    expect(creditLine("partial", ["hint"], "Recursion")).toBe("You used a hint, so this counts half toward Recursion. Try the next one on your own.");
    expect(creditLine("partial", ["hint", "recheck"], "Loops")).toBe(
      "This counts partly toward Loops, because you used a hint and this idea was already checked earlier this session.",
    );
    expect(creditLine("none", [], "Loops")).toBe(`${VERDICT_V2_COPY.noCredit} ${VERDICT_V2_COPY.tryOnOwn}`);
  });

  it("the skill in the design's words: the level, and a move within it", () => {
    expect(skillChangeLine("Recursion", ls(0.25), ls(0.4))).toBe("Recursion: Developing");
    expect(skillChangeLine("Big-O notation", ls(0.82), ls(0.9))).toBe("Big-O notation: Proficient, a little higher");
    expect(skillChangeLine("Recursion", ls(0.5), ls(0.45))).toBe("Recursion: Developing, a little lower");
    expect(skillChangeLine("Recursion", undefined, ls(0.4))).toBe("Recursion: Developing");
    expect(skillChangeLine("Recursion", ls(0.4), ls(0.4))).toBe("Recursion: Developing");
    expect(skillChangeLine("Recursion", ls(0.4), ls(0.4, false))).toBeNull(); // no measurement
  });
});

describe("the row", () => {
  it("half credit: the chip, the skill, the credit line", () => {
    render(<VerdictCard verdict="correct" credit="partial" reasons={["hint"]} concept="Recursion" before={ls(0.24)} after={ls(0.34)} held={false} />);
    const row = screen.getByTestId("loop-verdict");
    expect(row.getAttribute("data-credit")).toBe("partial");
    expect(screen.getByText("Correct, half credit").className).toContain("chip--accent");
    expect(screen.getByTestId("loop-verdict-skill").textContent).toBe("Recursion: Developing");
    expect(screen.getByTestId("loop-verdict-credit").textContent).toContain("counts half toward Recursion");
  });

  it("Not quite after a confident answer: an error chip and the one line", () => {
    render(<VerdictCard verdict="not_yet" concept="Recursion" held />);
    expect(screen.getByText("Not quite").className).toContain("chip--err");
    expect(screen.getByTestId("loop-verdict-sure").textContent).toBe(VERDICT_V2_COPY.sure);
    expect(screen.queryByTestId("loop-verdict-credit")).toBeNull();
  });
});
