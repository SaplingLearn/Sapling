// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TeachActions, conceptInSentence } from "./TeachActions";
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

const actions = (over: Partial<React.ComponentProps<typeof TeachActions>> = {}) => render(
  <TeachActions feedback={false} feedbackPending={false} continueDisabled={false} checkMeDisabled={false} pendingNote={false} streaming={false}
    checkNote={null} continueRef={{ current: null }} checkMeRef={{ current: null }} onContinue={() => {}} onCheckMe={() => {}} onExplainAgain={() => {}}
    {...over} />,
);

describe("the actions under the latest tutor turn (owner, 2026-12-05: not in the composer)", () => {
  it("while teaching: Check me and Explain it another way, quiet text actions with an icon", () => {
    row(null);
    const wrap = screen.getByTestId("loop-turn-actions");
    for (const id of ["loop-check-me", "loop-explain-again"]) {
      const b = screen.getByTestId(id);
      expect(wrap).toContainElement(b);
      expect(b.className).toContain("btn--link");
      expect(b.className).not.toContain("btn--primary");
      expect(b.querySelector("svg")).toBeTruthy();
    }
    expect(screen.getByTestId("loop-check-me").textContent).toBe("Check me");
    expect(screen.queryByTestId("loop-no-check-note")).toBeNull();
  });

  it("says so in a line when nothing can be checked; Check me can still be tried", () => {
    const note = checksUnavailableCopy(["Recursion"]);
    row(note);
    expect(screen.getByTestId("loop-no-check-note").textContent).toBe(note);
    expect(screen.getAllByRole("status")).toHaveLength(1); // said once, not also as the footnote
    expect(screen.getByTestId("loop-check-me")).toBeEnabled();
  });

  it("keeps a wait as the quiet line beside the actions", () => {
    row(PREPARING_COPY);
    expect(screen.queryByTestId("loop-no-check-note")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(PREPARING_COPY);
  });

  it("a chat: Check me on the concept, in a sentence", () => {
    actions({ concept: "Linked lists" });
    expect(screen.getByTestId("loop-check-me").textContent).toBe("Check me on linked lists");
    expect(screen.getByTestId("loop-explain-again")).toBeTruthy();
  });

  it("a chat about no concept offers no Check me", () => {
    actions({ concept: null });
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
    expect(screen.getByTestId("loop-explain-again")).toBeTruthy();
  });

  it("after a verdict: Continue leads as a small primary button, Check me follows; no Explain", () => {
    actions({ feedback: true });
    // The classes, not their order: ui/Button writes them base-variant-size,
    // and the order of a class attribute decides nothing.
    expect([...screen.getByTestId("loop-continue").classList].sort())
      .toEqual(["btn", "btn--primary", "btn--sm"]);
    expect(screen.getByTestId("loop-check-me").className).toContain("btn--link");
    expect(screen.queryByTestId("loop-explain-again")).toBeNull();
  });
});

describe("conceptInSentence", () => {
  it("lowers a sentence-case name and keeps the rest", () => {
    expect(conceptInSentence("Linked lists")).toBe("linked lists");
    expect(conceptInSentence("Recursion")).toBe("recursion");
    expect(conceptInSentence("Big-O notation")).toBe("Big-O notation");
    expect(conceptInSentence("Control Flow")).toBe("Control Flow");
    expect(conceptInSentence("SQL joins")).toBe("SQL joins");
  });
});
