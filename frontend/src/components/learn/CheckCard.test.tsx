// @vitest-environment jsdom
/**
 * The check card's chrome. W4.4's "Key verified" line was removed in the
 * Tutor redesign's subtract pass (trust chrome that changed no decision);
 * W4.1a's honest withheld-figure line stays.
 */
import React, { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopCheckItem } from "@/lib/api";
import { COMPOSER_ANSWER_NOTE, CheckCard } from "./CheckCard";
import { type Draft } from "./loopShared";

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

describe("CheckCard states (Chat.dc.html)", () => {
  it("live: Graded · concept · Full credit; How sure? · Hint · I don't know · Submit, and no reason field", () => {
    render(<CheckCard item={mc} conceptName="Big-O notation" draft={{ ...emptyDraft, option: "B" }} setDraft={vi.fn()} busy={false}
      hint={null} hintBusy={false} hintRetry={false} onSubmit={vi.fn()} onIdk={vi.fn()} onHint={vi.fn()} ladder={{ steps: [], waitUntil: null }} />);
    expect(screen.getByRole("heading", { name: /^Graded,\s?Big-O notation$/ })).toBeTruthy();
    expect(screen.getByTestId("question-credit").textContent).toBe("Full credit");
    expect(screen.queryByTestId("loop-attempt-reason")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "How sure?" })).toBeTruthy();
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint");
    expect(screen.getByTestId("loop-attempt-submit")).toBeEnabled();
    expect(screen.queryByTestId("loop-check-report-open")).toBeNull();
  });

  it("a written answer goes in the composer: no box, no Submit, the note says so", () => {
    render(<CheckCard item={baseItem} draft={emptyDraft} setDraft={vi.fn()} busy={false} hint={null} hintBusy={false} hintRetry={false}
      onSubmit={vi.fn()} onIdk={vi.fn()} onHint={vi.fn()} answerInComposer ladder={{ steps: [], waitUntil: null }} />);
    expect(screen.queryByTestId("loop-attempt-input")).toBeNull();
    expect(screen.queryByTestId("loop-attempt-submit")).toBeNull();
    expect(screen.getByTestId("loop-check-note").textContent).toBe(COMPOSER_ANSWER_NOTE);
  });

  it("answered with the graded key: a miss also marks the right row Correct", () => {
    render(<CheckCard item={mc} conceptName="Big-O notation" draft={{ ...emptyDraft, option: "A" }} setDraft={vi.fn()} busy={false}
      hint={null} hintBusy={false} hintRetry={false} onSubmit={vi.fn()} onIdk={vi.fn()} onHint={vi.fn()} ladder={{ steps: [], waitUntil: null }}
      answered={{ outcome: "wrong", correctOption: "B" }} />);
    expect(screen.getByTestId("loop-attempt-option-A").className).toContain("answer-option--chosen-wrong");
    expect(screen.getByTestId("loop-attempt-option-B").className).toContain("answer-option--correct");
    expect(screen.getByTestId("loop-attempt-option-B").textContent).toContain("Correct");
  });

  it("answered: the pick marked, the verdict at the foot, nothing to press", () => {
    render(<CheckCard item={mc} conceptName="Big-O notation" draft={{ ...emptyDraft, option: "A" }} setDraft={vi.fn()} busy={false}
      hint={null} hintBusy={false} hintRetry={false} onSubmit={vi.fn()} onIdk={vi.fn()} onHint={vi.fn()} ladder={{ steps: [], waitUntil: null }}
      answered={{ outcome: "wrong", verdict: <div data-testid="verdict-slot" /> }} />);
    expect(screen.getByTestId("loop-attempt-option-A").className).toContain("answer-option--chosen-wrong");
    expect(screen.getByTestId("loop-attempt-option-A").textContent).toContain("Incorrect");
    expect(screen.getByTestId("loop-attempt-option-B").className).toContain("answer-option--muted");
    expect(screen.getByTestId("verdict-slot")).toBeTruthy();
    expect(screen.queryByTestId("loop-attempt-submit")).toBeNull();
    expect(screen.queryByTestId("loop-hint-button")).toBeNull();
    expect(screen.queryByTestId("question-credit")).toBeNull();
  });
});
