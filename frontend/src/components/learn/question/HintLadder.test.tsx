// @vitest-environment jsdom
/**
 * A check's hints (design: Chat.dc.html "Written check with hints" and
 * "Worked example opened"): one Hint button walks the ladder, the steps stay
 * listed under the question, the check's label says what a right answer can
 * still earn, and a locked hint says why in the note line with a countdown on
 * the button.
 */
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopCheckItem } from "@/lib/api";
import { CheckCard } from "../CheckCard";
import { type Draft } from "../loopShared";
import { HINT_LADDER_COPY, clock, creditLabel, nextHintLabel, stepLabels, type HintLadderView, type HintStep } from "./HintLadder";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const item: LoopCheckItem = { question_hash: "qh", format: "free", difficulty: 2, prompt: "Write sum(n).", options: null };
const step = (rung: number, reply = `hint at ${rung}`): HintStep => ({ rung, reply });

function renderCard(ladder: HintLadderView, onHint = vi.fn()) {
  function Harness() {
    const [draft, setDraft] = useState<Draft>({ answer: "", option: "", reason: "", confidence: null });
    return (
      <CheckCard item={item} draft={draft} setDraft={setDraft} busy={false} hint={null} hintBusy={false} hintRetry={false}
        onSubmit={vi.fn()} onIdk={vi.fn()} onHint={onHint} ladder={ladder} inlineActions />
    );
  }
  render(<Harness />);
  return onHint;
}

describe("the ladder's rules", () => {
  it("names the next step: Hint, Hint 2, Show worked steps, then No more hints", () => {
    expect(nextHintLabel([])).toBe("Hint");
    expect(nextHintLabel([step(1)])).toBe("Hint 2");
    expect(nextHintLabel([step(1), step(2), step(3)])).toBe("Show worked steps");
    expect(nextHintLabel([step(1), step(4)])).toBe("No more hints");
    // A12/A122: an item that opens on its worked example jumps straight to H4
    expect(stepLabels([step(4)])).toEqual(["Worked steps."]);
    expect(stepLabels([step(1), step(2), step(4)])).toEqual(["Hint 1.", "Hint 2.", "Worked steps."]);
  });

  it("the credit a right answer can still earn", () => {
    expect(creditLabel([])).toBe("Full credit");
    expect(creditLabel([step(1), step(2)])).toBe("Half credit");
    expect(creditLabel([step(1), step(4)])).toBe("No credit");
  });

  it("counts down in minutes and seconds", () => {
    expect(clock(32)).toBe("0:32");
    expect(clock(65)).toBe("1:05");
    expect(clock(-3)).toBe("0:00");
  });
});

describe("on the check's turn (its own row: a plan-less session's)", () => {
  it("keeps every hint taken, names the next step and drops the credit", () => {
    renderCard({ steps: [step(1, "What should sum(0) return?")], waitUntil: null });
    expect(screen.getByTestId("loop-hint-reply").textContent).toBe("Hint 1. What should sum(0) return?");
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint 2");
    expect(screen.getByTestId("question-credit").textContent).toBe("Half credit");
  });

  it("before the worked steps the note says what they cost; after them the ladder is spent", () => {
    renderCard({ steps: [step(1), step(2), step(3)], waitUntil: null });
    expect(screen.getByTestId("loop-check-note").textContent).toBe(HINT_LADDER_COPY.stepsWarning);
    cleanup();
    const onHint = renderCard({ steps: [step(1), step(4)], waitUntil: null });
    expect(screen.getByTestId("loop-hint-button").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    expect(onHint).not.toHaveBeenCalled();
    expect(screen.getByTestId("question-credit").textContent).toBe("No credit");
  });

  it("a locked hint counts down on the button and says why", () => {
    vi.useFakeTimers();
    const onHint = renderCard({ steps: [], waitUntil: Date.now() + 8000 });
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint in 0:08");
    expect(screen.getByTestId("loop-check-note").textContent).toBe(HINT_LADDER_COPY.locked);
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    expect(onHint).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(8500); });
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint");
  });
});
