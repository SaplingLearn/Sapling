// @vitest-environment jsdom
/**
 * The wrap-up as a turn in the conversation (design: Chat.dc.html "Wrap-up"):
 * the lead (what moved, the summary is below), the one thing to
 * try next time, the summary's card, the rating, then New session · Back.
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../WrapUpRating", () => ({
  WrapUpRating: ({ onRated }: { onRated?: () => void }) => <button data-testid="rating-stub" onClick={onRated} />,
}));

import type { LoopCloseConcept, LoopCloseResponse } from "@/lib/api";
import { WRAPUP_COPY, WrapUpV2, wrapHeadline, wrapLead } from "./WrapUpV2";

afterEach(cleanup);

const names = new Map([["rec", "Recursion"], ["bigo", "Big-O notation"]]);
const c = (node_id: string, p_before: number, p_after: number): LoopCloseConcept => ({ node_id, p_before, p_after });
const close = (concepts: LoopCloseConcept[]): LoopCloseResponse => ({
  close: { summary: "s", self_eval: "", if_then: "if you get stuck on a recursive problem, write the base case first.", concepts, misconceptions: [], model_written: true },
  model_written: true, close_phase: "teach",
});

function renderWrap(rating: { sessionId: string } | null, onNew = vi.fn(), back = vi.fn()) {
  render(
    <WrapUpV2 close={close([c("rec", 0.24, 0.4), c("bigo", 0.82, 0.86)])} names={names} onNew={onNew} rating={rating}
      headingRef={() => {}} summary={<div data-testid="summary-card" />} back={{ label: "Back to CS 112", onClick: back }} />,
  );
  return { onNew, back };
}

describe("what the wrap-up says", () => {
  it("leads with the biggest level-up, else holds steady, else nothing measured", () => {
    expect(wrapHeadline([c("rec", 0.24, 0.4), c("bigo", 0.82, 0.86)], names)).toEqual({ text: "Recursion moved up to Developing", leadId: "rec" });
    expect(wrapHeadline([c("bigo", 0.82, 0.86)], names).text).toBe(WRAPUP_COPY.steady);
    expect(wrapHeadline([], names).text).toBe(WRAPUP_COPY.nothingMeasured);
    // a concept nothing names is never led with as "A concept": the next named one leads
    expect(wrapHeadline([c("gone", 0.1, 0.9), c("rec", 0.24, 0.4)], names)).toEqual({ text: "Recursion moved up to Developing", leadId: "rec" });
    expect(wrapLead([c("rec", 0.24, 0.4)], names)).toBe("Nice work. Recursion moved up to Developing. The full summary is below.");
    expect(wrapLead([c("bigo", 0.82, 0.86)], names)).toBe(`${WRAPUP_COPY.steady}. ${WRAPUP_COPY.summaryBelow}`);
  });
});

describe("the turn", () => {
  it("the lead and next time, the summary card, the rating; the way on once rated", () => {
    const { onNew, back } = renderWrap({ sessionId: "s1" });
    expect(screen.getByTestId("loop-close-summary").textContent).toContain("Nice work. Recursion moved up to Developing.");
    expect(screen.getByTestId("loop-close-if-then").textContent).toBe(`${WRAPUP_COPY.nextTime} if you get stuck on a recursive problem, write the base case first.`);
    expect(screen.getByTestId("summary-card")).toBeTruthy();
    expect(screen.queryByTestId("loop-close-new-session")).toBeNull();
    fireEvent.click(screen.getByTestId("rating-stub"));
    fireEvent.click(screen.getByTestId("loop-close-new-session"));
    fireEvent.click(screen.getByTestId("loop-close-back"));
    expect(onNew).toHaveBeenCalled();
    expect(back).toHaveBeenCalled();
  });

  it("no rating asked: the way on shows at once", () => {
    renderWrap(null);
    expect(screen.getByTestId("loop-close-new-session").className).toContain("btn--primary");
  });
});
