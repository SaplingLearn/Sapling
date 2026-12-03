// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TeachActions } from "./TeachActions";
import { checksUnavailableCopy, FEEDBACK_PENDING_COPY, isNoCheckNote, NO_ITEM_COPY, PLAN_DONE_COPY, PREPARING_COPY } from "./checkNote";

afterEach(cleanup);

const row = (checkNote: string | null) => render(
  <TeachActions feedback={false} feedbackPending={false} continueDisabled={false} checkMeDisabled={false} pendingNote={false} streaming={false}
    checkNote={checkNote} continueRef={{ current: null }} checkMeRef={{ current: null }} onContinue={() => {}} onCheckMe={() => {}} onExplainAgain={() => {}} />,
);

describe("the notes that say nothing can be checked", () => {
  it("are the no-question and plan-done notes, not a wait", () => {
    for (const note of [NO_ITEM_COPY, PLAN_DONE_COPY, checksUnavailableCopy(["Recursion", "Stacks"])]) expect(isNoCheckNote(note)).toBe(true);
    for (const note of [null, PREPARING_COPY, FEEDBACK_PENDING_COPY]) expect(isNoCheckNote(note)).toBe(false);
  });
});

describe("the action row while teaching", () => {
  it("leads with Check me", () => {
    row(null);
    expect(screen.getByTestId("loop-check-me").className).toContain("btn--primary");
    expect(screen.queryByTestId("loop-no-check-note")).toBeNull();
  });

  it("says so as a notice when nothing can be checked, and Check me stops leading", () => {
    const note = checksUnavailableCopy(["Recursion"]);
    row(note);
    expect(screen.getByTestId("loop-no-check-note").textContent).toBe(note);
    expect(screen.getAllByRole("status")).toHaveLength(1); // said once, not also as the footnote
    expect(screen.getByTestId("loop-check-me").className).not.toContain("btn--primary");
    expect(screen.getByTestId("loop-check-me")).toBeEnabled();
  });

  it("keeps a wait as the quiet line beside the buttons", () => {
    row(PREPARING_COPY);
    expect(screen.queryByTestId("loop-no-check-note")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(PREPARING_COPY);
    expect(screen.getByTestId("loop-check-me").className).toContain("btn--primary");
  });
});
