// @vitest-environment jsdom
/**
 * The check card's chrome. W4.4's "Key verified" line was removed in the
 * Tutor redesign's subtract pass (trust chrome that changed no decision);
 * W4.1a's honest withheld-figure line stays.
 */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopCheckItem } from "@/lib/api";
import { CheckCard, CheckHintButton } from "./CheckCard";
import { OPEN_QUESTION_ID, type Draft } from "./loopShared";

afterEach(cleanup);

const emptyDraft: Draft = {
  answer: "",
  option: "",
  reason: "",
  confidence: null,
};

const baseItem: LoopCheckItem = {
  question_hash: "qh-k",
  format: "free",
  difficulty: 2,
  prompt: "Why does the base case stop?",
  options: null,
};

function renderCard(item: LoopCheckItem) {
  function Harness() {
    const [draft, setDraft] = useState<Draft>(emptyDraft);
    return (
      <CheckCard
        item={item}
        draft={draft}
        setDraft={setDraft}
        busy={false}
        hint={null}
        hintBusy={false}
        hintRetry={false}
        onSubmit={vi.fn()}
        onIdk={vi.fn()}
        onHint={vi.fn()}
        ladder={{ steps: [], waitUntil: null }}
      />
    );
  }
  return render(<Harness />);
}

describe("CheckCard chrome", () => {
  it("shows no Key verified line, even when the pose carries key_verified", () => {
    renderCard({ ...baseItem, key_verified: true });
    expect(screen.queryByTestId("loop-key-verified")).toBeNull();
    expect(screen.queryByText(/Key verified/)).toBeNull();
  });

  it("omits chrome without key_verified (never invents trust)", () => {
    renderCard(baseItem);
    expect(screen.queryByTestId("loop-key-verified")).toBeNull();
  });
});

const mc: LoopCheckItem = {
  question_hash: "qh-mc", format: "mc_reason", difficulty: 2, prompt: "What is the running time?",
  options: [{ letter: "A", text: "O(n)" }, { letter: "B", text: "O(n²)" }],
};

describe("CheckCard: a check as a tutor turn (owner, 2026-12-06)", () => {
  const card = (over: Partial<React.ComponentProps<typeof CheckCard>> = {}) => render(
    <CheckCard item={baseItem} conceptName="Recursion" draft={emptyDraft} setDraft={vi.fn()} busy={false} hint={null}
      hintBusy={false} hintRetry={false} onSubmit={vi.fn()} onIdk={vi.fn()} onHint={vi.fn()} ladder={{ steps: [], waitUntil: null }} {...over} />,
  );

  it("the question is a plain tutor turn under a quiet label: Check · concept, never Graded, no box or band", () => {
    card();
    const turn = screen.getByTestId("loop-check-card");
    expect(screen.getByRole("heading", { name: /^Check,\s?Recursion$/ })).toBeTruthy();
    expect(turn.textContent).not.toMatch(/Graded|Quick check/);
    expect(turn.getAttribute("data-graded")).toBe("true"); // a state hook: still graded
    // the tutor turn's place and type: left, 85% of the column, the body face
    expect(turn.className).toContain("max-w-[85%]");
    expect(turn.className).toContain("self-start");
    expect(turn.className).not.toMatch(/\bcard\b|(?<!box-)border|rounded|bg-/);
    const prompt = screen.getByTestId("loop-check-prompt");
    expect(prompt.textContent).toBe("Why does the base case stop?");
    expect(prompt.querySelector("p")?.className).toContain("font-sans");
    expect(prompt.querySelector("p")?.className).not.toContain("font-serif");
    // the composer is described by it
    expect(prompt.querySelector("p")?.id).toBe(OPEN_QUESTION_ID);
  });

  it("a written check: no field, no Submit, no row and no 'type it below' line (the composer answers it)", () => {
    card();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByTestId("loop-attempt-submit")).toBeNull();
    expect(screen.queryByTestId("loop-hint-button")).toBeNull();
    expect(screen.queryByTestId("loop-attempt-idk")).toBeNull();
    expect(screen.queryByTestId("loop-check-note")).toBeNull();
    expect(screen.queryByTestId("question-credit")).toBeNull(); // nothing to say before a hint
  });

  it("a plan-less session's written check keeps How sure? / Hint / I don't know on the turn", () => {
    card({ inlineActions: true });
    expect(screen.getByRole("radiogroup", { name: "How sure?" })).toBeTruthy();
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint");
    expect(screen.getByTestId("loop-attempt-idk")).toBeTruthy();
    expect(screen.queryByTestId("loop-attempt-submit")).toBeNull();
  });

  it("multiple choice: its options and its row, answered on the turn", () => {
    card({ item: mc, conceptName: "Big-O notation", draft: { ...emptyDraft, option: "B" } });
    expect(screen.getByRole("heading", { name: /^Check,\s?Big-O notation$/ })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "What is the running time?" })).toBeTruthy();
    expect(screen.queryByTestId("loop-attempt-reason")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "How sure?" })).toBeTruthy();
    expect(screen.getByTestId("loop-attempt-submit")).toBeEnabled();
    expect(screen.queryByTestId("loop-check-report-open")).toBeNull();
  });

  it("a hint taken: listed as plain text under the question, and the label says what is left to earn", () => {
    card({ ladder: { steps: [{ rung: 1, reply: "Think about n = 0." }], waitUntil: null } });
    const step = screen.getByTestId("loop-hint-reply");
    expect(step.textContent).toBe("Hint 1. Think about n = 0.");
    expect(step.className).not.toMatch(/\bbg-|border|rounded/);
    expect(screen.getByRole("heading", { name: /^Check,\s?Recursion,\s?Half credit$/ })).toBeTruthy();
    expect(screen.getByTestId("question-credit").textContent).toBe("Half credit");
  });

  it("answered with the graded key: a miss also marks the right row Correct", () => {
    card({ item: mc, draft: { ...emptyDraft, option: "A" }, answered: { outcome: "wrong", correctOption: "B" } });
    expect(screen.getByTestId("loop-attempt-option-A").className).toContain("answer-option--chosen-wrong");
    expect(screen.getByTestId("loop-attempt-option-B").className).toContain("answer-option--correct");
    expect(screen.getByTestId("loop-attempt-option-B").textContent).toContain("Correct");
  });

  it("answered: the record — the pick marked, nothing to press, no verdict of its own", () => {
    card({ item: mc, draft: { ...emptyDraft, option: "A" }, answered: { outcome: "wrong" } });
    expect(screen.getByTestId("loop-check-card").getAttribute("data-answered")).toBe("true");
    expect(screen.getByTestId("loop-attempt-option-A").className).toContain("answer-option--chosen-wrong");
    expect(screen.getByTestId("loop-attempt-option-A").textContent).toContain("Incorrect");
    expect(screen.getByTestId("loop-attempt-option-B").className).toContain("answer-option--muted");
    expect(screen.queryByTestId("loop-attempt-submit")).toBeNull();
    expect(screen.queryByTestId("loop-hint-button")).toBeNull();
    expect(screen.queryByTestId("loop-verdict")).toBeNull();
    // the composer is no longer described by an answered question
    expect(document.getElementById(OPEN_QUESTION_ID)).toBeNull();
  });
});

describe("CheckHintButton", () => {
  it("in the composer: a bare text action, its cost in its accessible description, not on screen", async () => {
    const onHint = vi.fn();
    render(<CheckHintButton ladder={{ steps: [], waitUntil: null }} busy={false} hintBusy={false} hintRetry={false} onHint={onHint} inComposer />);
    const button = screen.getByTestId("loop-hint-button");
    expect(button.textContent).toBe("Hint");
    expect(button.className).not.toContain("btn");
    expect(button).toHaveAccessibleDescription("Uses half the credit");
    expect(screen.queryByText("Uses half the credit", { ignore: "[hidden]" })).toBeNull();
    // the tooltip says it on hover and focus
    fireEvent.focus(button);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Uses half the credit");
    fireEvent.click(button);
    expect(onHint).toHaveBeenCalledOnce();
  });

  it("the worked steps next: they use all the credit", () => {
    render(<CheckHintButton ladder={{ steps: [{ rung: 3, reply: "…" }], waitUntil: null }} busy={false} hintBusy={false} hintRetry={false} onHint={vi.fn()} inComposer />);
    const button = screen.getByTestId("loop-hint-button");
    expect(button.textContent).toBe("Show worked steps");
    expect(button).toHaveAccessibleDescription("Uses all the credit");
  });

  it("while a hint loads it keeps focus and does nothing", () => {
    const onHint = vi.fn();
    render(<CheckHintButton ladder={{ steps: [], waitUntil: null }} busy={false} hintBusy hintRetry={false} onHint={onHint} inComposer />);
    const button = screen.getByTestId("loop-hint-button");
    expect(button.textContent).toBe("Hint…");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button).not.toHaveAccessibleDescription();
    fireEvent.click(button);
    expect(onHint).not.toHaveBeenCalled();
  });
});
