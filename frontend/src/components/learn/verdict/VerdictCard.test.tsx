// @vitest-environment jsdom
/**
 * A graded answer's verdict, as quiet lines under the tutor's feedback
 * (owner, 2026-12-06): the result in plain words, the concept's level, and at
 * most one muted line. No chip, card or colour.
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { LoopLearnerState } from "@/lib/api";
import { VERDICT_V2_COPY, Verdict, creditLine, skillChangeLine, verdictTitle } from "./VerdictCard";

afterEach(cleanup);

const ls = (p_known: number, measured?: false): LoopLearnerState =>
  ({ node_id: "n1", p_known, band: p_known < 0.3 ? "novice" : p_known < 0.8 ? "develop" : "profic", ...(measured === false ? { measured } : {}) });

describe("what the verdict says", () => {
  it("the result in quiet words: Right, Partly right (it counts in part), Not quite", () => {
    expect(verdictTitle("correct", "full")).toBe("Right");
    expect(verdictTitle("correct", "partial")).toBe("Partly right");
    expect(verdictTitle("correct", "none")).toBe("Right");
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

  it("the skill in the design's words: the level alone (the card names the concept), and a move within it", () => {
    expect(skillChangeLine(ls(0.25), ls(0.4))).toBe("Developing");
    expect(skillChangeLine(ls(0.82), ls(0.9))).toBe("Proficient, a little higher");
    expect(skillChangeLine(ls(0.5), ls(0.45))).toBe("Developing, a little lower");
    expect(skillChangeLine(undefined, ls(0.4))).toBe("Developing");
    expect(skillChangeLine(ls(0.4), ls(0.4))).toBe("Developing");
    expect(skillChangeLine(ls(0.4), ls(0.4, false))).toBeNull(); // no measurement
  });
});

describe("the lines", () => {
  it("half credit: Right in plain words, the concept's level, the credit line; no chip or colour", () => {
    render(<Verdict verdict="correct" credit="partial" reasons={["hint"]} concept="Recursion" before={ls(0.24)} after={ls(0.34)} held={false} />);
    const lines = screen.getByTestId("loop-verdict");
    expect(lines.getAttribute("data-credit")).toBe("partial");
    expect(lines.textContent).toMatch(/^Partly right\W+Recursion: Developing/);
    expect(screen.getByTestId("loop-verdict-skill").textContent).toBe("Developing");
    expect(screen.getByTestId("loop-verdict-credit").textContent).toContain("counts half toward Recursion");
    expect(lines.querySelector(".chip")).toBeNull();
    expect(lines.className).toContain("text-text-muted");
    expect(lines.className).not.toMatch(/\bbg-|border|rounded/);
  });

  it("Not quite after a confident answer: the one line", () => {
    render(<Verdict verdict="not_yet" concept="Recursion" held />);
    expect(screen.getByTestId("loop-verdict-title").textContent).toBe("Not quite");
    expect(screen.getByTestId("loop-verdict-sure").textContent).toBe(VERDICT_V2_COPY.sure);
    expect(screen.queryByTestId("loop-verdict-credit")).toBeNull();
    expect(screen.queryByTestId("loop-verdict-skill")).toBeNull();
  });

  it("carries more quiet lines after its own (a chat's Counts toward)", () => {
    render(<Verdict verdict="correct" concept="Stacks" held={false}><p data-testid="more">Counts toward Stacks.</p></Verdict>);
    expect(screen.getByTestId("loop-verdict").contains(screen.getByTestId("more"))).toBe(true);
  });
});
