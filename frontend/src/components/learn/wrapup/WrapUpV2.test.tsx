// @vitest-environment jsdom
/**
 * The wrap-up as ONE tutor turn after the lesson (design: Chat.dc.html
 * "Wrap-up"): the lead (what moved; the summary is below only when its card
 * is), the card, the one thing to try next time, the goal's prerequisites by
 * name, the rating. The way on is the read-only bar's.
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../WrapUpRating", () => ({
  WrapUpRating: () => <section data-testid="rating-stub" />,
}));

import type { LoopCloseConcept, LoopCloseResponse } from "@/lib/api";
import { WRAPUP_COPY, WrapUpV2, wrapHeadline, wrapLead } from "./WrapUpV2";

afterEach(cleanup);

const names = new Map([["rec", "Recursion"], ["bigo", "Big-O notation"]]);
const c = (node_id: string, p_before: number, p_after: number): LoopCloseConcept => ({ node_id, p_before, p_after });
const close = (concepts: LoopCloseConcept[], if_then = "if you get stuck on a recursive problem, write the base case first."): LoopCloseResponse => ({
  close: { summary: "s", self_eval: "", if_then, concepts, misconceptions: [], model_written: true },
  model_written: true, close_phase: "teach",
});

function renderWrap({ concepts = [c("rec", 0.24, 0.4), c("bigo", 0.82, 0.86)], summary = true, goalLine = null as string | null, if_then = undefined as string | undefined } = {}) {
  return render(
    <WrapUpV2 close={close(concepts, if_then)} names={names} rating={{ sessionId: "s1" }}
      headingRef={() => {}} summary={summary ? <div data-testid="summary-card" /> : null} goalLine={goalLine} />,
  );
}

describe("what the wrap-up says", () => {
  it("leads with the biggest level-up, else holds steady, else says nothing was answered", () => {
    expect(wrapHeadline([c("rec", 0.24, 0.4), c("bigo", 0.82, 0.86)], names)).toEqual({ text: "Recursion moved up to Developing.", leadId: "rec" });
    expect(wrapHeadline([c("bigo", 0.82, 0.86)], names).text).toBe(WRAPUP_COPY.steady);
    expect(wrapHeadline([], names).text).toBe("You didn't answer any questions this session, so your progress stays where it was.");
    // a concept nothing names is never led with as "A concept": the next named one leads
    expect(wrapHeadline([c("gone", 0.1, 0.9), c("rec", 0.24, 0.4)], names)).toEqual({ text: "Recursion moved up to Developing.", leadId: "rec" });
  });

  it("says the summary is below only when its card is", () => {
    expect(wrapLead([c("rec", 0.24, 0.4)], names, true)).toBe("Nice work. Recursion moved up to Developing. The full summary is below.");
    expect(wrapLead([c("rec", 0.24, 0.4)], names, false)).toBe("Nice work. Recursion moved up to Developing.");
    expect(wrapLead([c("bigo", 0.82, 0.86)], names, true)).toBe(`${WRAPUP_COPY.steady} ${WRAPUP_COPY.summaryBelow}`);
    expect(wrapLead([], names, false)).toBe(WRAPUP_COPY.nothingMeasured);
  });
});

describe("the turn", () => {
  it("is one tutor turn: the lead, the summary card, next time, the goal, the rating — and no way on of its own", () => {
    renderWrap({ goalLine: "Your goal needs practice on Recursion first." });
    const turn = screen.getByTestId("loop-wrapup-v2");
    expect(screen.getByTestId("loop-close-summary").textContent).toBe("Nice work. Recursion moved up to Developing. The full summary is below.");
    expect(screen.getByTestId("loop-close-if-then").textContent).toBe(`${WRAPUP_COPY.nextTime} if you get stuck on a recursive problem, write the base case first.`);
    expect(screen.getByTestId("loop-close-goal").textContent).toBe("Your goal needs practice on Recursion first.");
    for (const id of ["loop-close-headline", "summary-card", "loop-close-if-then", "loop-close-goal", "rating-stub"]) {
      expect(turn.contains(screen.getByTestId(id))).toBe(true);
    }
    // New session and the course are the read-only bar's (ReadOnlyBar), not the turn's
    expect(turn.querySelectorAll("button")).toHaveLength(0);
  });

  it("with no summary card and nothing answered: no 'below', no next time, no goal line", () => {
    renderWrap({ concepts: [], summary: false, if_then: "" });
    expect(screen.getByTestId("loop-close-summary").textContent).toBe(WRAPUP_COPY.nothingMeasured);
    expect(screen.queryByTestId("loop-close-if-then")).toBeNull();
    expect(screen.queryByTestId("loop-close-goal")).toBeNull();
  });
});
