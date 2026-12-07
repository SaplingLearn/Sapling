// @vitest-environment jsdom
/**
 * The check-in (design: Chat.dc.html "Check-in, in the chat"; wf-session):
 * "Not graded" cards, How sure? · I don't know · Submit, no right or wrong,
 * and an answered card stays as the record with nothing to press.
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopProbeItem } from "@/lib/api";
import { PROBE_COMPOSER_NOTE, ProbeCard, ProbePanel, probeMeta } from "./ProbePanel";
import { type Draft } from "./loopShared";
import { OPEN_QUESTION_ID } from "./loopShared";

afterEach(cleanup);

const d = (p: Partial<Draft> = {}): Draft => ({ answer: "", option: "", reason: "", confidence: null, ...p });
const mc = {
  check_item_id: "i1", question_hash: "qh", node_id: "n1", format: "mc_reason", difficulty: 1,
  prompt: "Which grows faster as n gets large?", options: [{ letter: "A", text: "n log n" }, { letter: "B", text: "n²" }],
} as LoopProbeItem;
const free = { ...mc, question_hash: "qf", format: "free", options: null } as LoopProbeItem;

describe("ProbeCard", () => {
  it("says how many questions the check-in can still ask (the backend's upper bound)", () => {
    expect(probeMeta(2, 5)).toBe("Check-in · 2 of up to 5");
    expect(probeMeta(3, 3)).toBe("Check-in · 3 of 3");
    expect(probeMeta(3, undefined)).toBe("Check-in · 3");
    expect(probeMeta(4, 2)).toBe("Check-in · 4"); // a stale bound is never shown below the number
    render(<ProbeCard item={{ ...mc, max_questions: 6 }} number={1} draft={d()} setDraft={vi.fn()} busy={false} onSubmit={vi.fn()} onIdk={vi.fn()} />);
    expect(screen.getByText("Check-in · 1 of up to 6")).toBeTruthy();
  });


  it("a not-graded card numbered in the check-in; Submit waits for a pick, never a reason", () => {
    const onSubmit = vi.fn();
    render(<ProbeCard item={mc} number={3} draft={d({ option: "B" })} setDraft={vi.fn()} busy={false} onSubmit={onSubmit} onIdk={vi.fn()} />);
    expect(screen.getByRole("region", { name: /^Not graded,\s?Check-in · 3$/ })).toBeTruthy();
    expect(screen.queryByTestId("loop-probe-reason")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "How sure?" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("loop-probe-submit"));
    expect(onSubmit).toHaveBeenCalled();
  });

  it("a written answer goes in the composer: no box, no Submit, the note says so", () => {
    render(<ProbeCard item={free} number={1} draft={d()} setDraft={vi.fn()} busy={false} onSubmit={vi.fn()} onIdk={vi.fn()} answerInComposer />);
    expect(screen.queryByTestId("loop-probe-input")).toBeNull();
    expect(screen.queryByTestId("loop-probe-submit")).toBeNull();
    expect(screen.getByText(PROBE_COMPOSER_NOTE)).toBeTruthy();
    expect(screen.getByTestId("loop-probe-idk")).toBeTruthy();
    // the question describes the composer (spec §13 A135): its prompt carries the shared id
    expect(document.getElementById(OPEN_QUESTION_ID)?.textContent).toBe(free.prompt);
  });

  it("answered: the pick kept, never marked right or wrong, nothing to press", () => {
    render(<ProbeCard item={mc} number={1} draft={d({ option: "B" })} setDraft={vi.fn()} busy={false} onSubmit={vi.fn()} onIdk={vi.fn()} answered />);
    const picked = screen.getByTestId("loop-probe-option-B");
    expect(picked.className).toContain("answer-option--selected");
    expect(screen.getByTestId("loop-probe-option-A").className).toContain("answer-option--muted");
    expect(picked.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByTestId("loop-probe-submit")).toBeNull();
    expect(screen.queryByTestId("loop-probe-idk")).toBeNull();
  });
});

describe("ProbePanel", () => {
  it("a failed load offers a retry, never an empty card", () => {
    const onRetry = vi.fn();
    render(<ProbePanel item={null} count={2} draft={d()} setDraft={vi.fn()} note={null} busy={false} loadFailed onSubmit={vi.fn()} onIdk={vi.fn()} onRetry={onRetry} />);
    fireEvent.click(screen.getByTestId("loop-probe-retry"));
    expect(onRetry).toHaveBeenCalled();
  });

  it("the open question is numbered after the ones answered", () => {
    render(<ProbePanel item={mc} count={2} draft={d()} setDraft={vi.fn()} note={null} busy={false} loadFailed={false} onSubmit={vi.fn()} onIdk={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText("Check-in · 3")).toBeTruthy();
  });
});
