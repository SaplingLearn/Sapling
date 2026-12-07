// @vitest-environment jsdom
/**
 * Concept types (Phase 3 step 7; spec §4.11–§4.15).
 *
 * These ask a student to say what they understand rather than recognise it,
 * so the interaction has to be unambiguous: a student unsure what the widget
 * wants writes less, and less writing is less evidence.
 *
 * `connect` and `compare` are grids with no dragging at all — §13 A135 wants
 * a keyboard path for every drag type, and these two never needed dragging:
 * a select per row is the same answer, works on a phone, and reads properly
 * to a screen reader.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  CompareQuestion,
  ConnectQuestion,
  DIALOGUE_MAX_TURNS,
  DialogueQuestion,
  ExplainQuestion,
  FlawQuestion,
  compareAnswered,
  connectAnswered,
  dialogueAnswered,
  explainAnswered,
  flawAnswered,
  studentTurns,
} from "./TypeC";
import { rendererFor } from "./index";

afterEach(() => cleanup());

// ── explain (§4.11) ─────────────────────────────────────────────────────────

it("needs three words", () => {
  expect(explainAnswered({ text: "two words" })).toBe(false);
  expect(explainAnswered({ text: "now three words" })).toBe(true);
});

it("invites the student's own words", () => {
  render(<ExplainQuestion payload={{ prompt: "Why?" }} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-explain-input")).toHaveAttribute(
    "placeholder",
    "In your own words…",
  );
});

// ── connect (§4.12) ─────────────────────────────────────────────────────────

const CONNECT = {
  left: ["Mitochondria", "Ribosome"],
  right: ["Protein synthesis", "Respiration"],
};

it("pairs by clicking an item then its match", () => {
  // The handoff's own interaction. Every item is a button, so this is
  // already the keyboard path — nothing parallel to maintain.
  const onDraft = vi.fn();
  render(<ConnectQuestion payload={CONNECT} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-connect-left-0"));
  fireEvent.click(screen.getByTestId("quiz-v2-connect-right-1"));
  expect(onDraft).toHaveBeenCalledWith({ pairs: { "0": 1 } });
});

it("says what it is matching", () => {
  render(<ConnectQuestion payload={CONNECT} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-connect-how")).toHaveTextContent("Click an item, then its match");
  fireEvent.click(screen.getByTestId("quiz-v2-connect-left-1"));
  expect(screen.getByTestId("quiz-v2-connect-how")).toHaveTextContent("Ribosome");
});

it("tells a screen reader what is paired with what", () => {
  render(<ConnectQuestion payload={CONNECT} draft={{ pairs: { "0": 1 } }} onDraft={vi.fn()} />);
  expect(screen.getByLabelText("Mitochondria, paired with Respiration")).toBeInTheDocument();
  expect(screen.getByLabelText("Ribosome, not paired")).toBeInTheDocument();
});

it("records a pairing and keeps the others", () => {
  const onDraft = vi.fn();
  render(<ConnectQuestion payload={CONNECT} draft={{ pairs: { "0": 1 } }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-connect-left-1"));
  fireEvent.click(screen.getByTestId("quiz-v2-connect-right-0"));
  expect(onDraft).toHaveBeenCalledWith({ pairs: { "0": 1, "1": 0 } });
});

it("drags an item onto its match", () => {
  // Both paths call the same `pair`, so they cannot drift.
  const onDraft = vi.fn();
  render(<ConnectQuestion payload={CONNECT} draft={null} onDraft={onDraft} />);
  const source = screen.getByTestId("quiz-v2-connect-left-0");
  const target = screen.getByTestId("quiz-v2-connect-right-1");
  fireEvent.dragStart(source);
  fireEvent.dragOver(target);
  fireEvent.drop(target);
  expect(onDraft).toHaveBeenCalledWith({ pairs: { "0": 1 } });
});

it("needs every row paired", () => {
  expect(connectAnswered({ pairs: { "0": 1 } }, CONNECT)).toBe(false);
  expect(connectAnswered({ pairs: { "0": 1, "1": 0 } }, CONNECT)).toBe(true);
});

it("counts a pairing to the first option", () => {
  expect(connectAnswered({ pairs: { "0": 0, "1": 0 } }, CONNECT)).toBe(true);
});

// ── compare (§4.13) ─────────────────────────────────────────────────────────

const COMPARE = {
  columns: ["Mitosis", "Meiosis"],
  rows: ["Divisions", "Daughter cells"],
};

it("is a real table with row and column headers", () => {
  render(<CompareQuestion payload={COMPARE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getAllByRole("rowheader")).toHaveLength(2);
  expect(screen.getAllByRole("columnheader").length).toBeGreaterThanOrEqual(2);
});

it("names each cell by its row and column", () => {
  // "Divisions, Meiosis" tells a screen reader user where they are; a bare
  // "cell" does not.
  render(<CompareQuestion payload={COMPARE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByLabelText("Divisions, Meiosis")).toBeInTheDocument();
});

it("uses a select when the payload offers cell options", () => {
  render(
    <CompareQuestion
      payload={{ ...COMPARE, cell_options: ["One", "Two"] }}
      draft={null}
      onDraft={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-cell-0-0").tagName).toBe("SELECT");
});

it("uses a text box when it does not", () => {
  render(<CompareQuestion payload={COMPARE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-cell-0-0").tagName).toBe("INPUT");
});

it("needs every cell", () => {
  // `cells` is the server's grid — `list[list[int | str | None]]`, the
  // same shape as the key. It used to be a flat record keyed "0.0", which
  // parsed as nothing, so `compare` could not be answered at all.
  expect(compareAnswered({ cells: [["one", "two"]] }, COMPARE)).toBe(false);
  expect(compareAnswered({ cells: [["a", "b"], ["c", "d"]] }, COMPARE)).toBe(true);
});

it("does not count a whitespace cell", () => {
  expect(compareAnswered({ cells: [["a", " "], ["c", "d"]] }, COMPARE)).toBe(false);
});

// ── flaw (§4.14) ────────────────────────────────────────────────────────────

const FLAW = { lines: ["All swans are white.", "This is a swan.", "So it is white."] };

it("asks for the fix only after a line is picked", () => {
  // §4.14 scores a wrong line at 0 whatever the fix says. Asking for the
  // fix first invites a paragraph that cannot earn anything.
  const { rerender } = render(<FlawQuestion payload={FLAW} draft={null} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-flaw-fix-input")).toBeNull();
  rerender(<FlawQuestion payload={FLAW} draft={{ line: 0 }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toBeInTheDocument();
});

it("needs both a line and a fix", () => {
  expect(flawAnswered({ line: 0 })).toBe(false);
  expect(flawAnswered({ fix: "swans can be black" })).toBe(false);
  expect(flawAnswered({ line: 0, fix: "swans can be black" })).toBe(true);
});

it("counts line 0 as a pick", () => {
  expect(flawAnswered({ line: 0, fix: "x" })).toBe(true);
});

it("keeps the fix when the line changes", () => {
  const onDraft = vi.fn();
  render(<FlawQuestion payload={FLAW} draft={{ line: 0, fix: "my fix" }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-flaw-lines-option-2"));
  expect(onDraft).toHaveBeenCalledWith({ line: 2, fix: "my fix" });
});

// ── dialogue (§4.15) ────────────────────────────────────────────────────────

const DIALOGUE = { persona: "Sam", opening: "I think heavier things fall faster." };

it("shows the opening and the persona", () => {
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-dialogue-opening")).toHaveTextContent("heavier things");
  expect(screen.getByLabelText("Reply to Sam")).toBeInTheDocument();
});

it("finishes after a single turn", () => {
  // §4.15. A conversation that corrected the misunderstanding in one
  // sentence is a complete answer; demanding more would reward padding.
  expect(dialogueAnswered({ transcript: [{ speaker: "student", text: "Not in a vacuum." }] })).toBe(true);
  expect(dialogueAnswered(null)).toBe(false);
});

it("does not count the persona's turns as the student's", () => {
  const draft = { transcript: [{ speaker: "persona", text: "I think…" }] };
  expect(studentTurns(draft)).toBe(0);
  expect(dialogueAnswered(draft)).toBe(false);
});

it("appends a reply to the transcript", () => {
  const onDraft = vi.fn();
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} />);
  fireEvent.change(screen.getByTestId("quiz-v2-dialogue-reply-input"), {
    target: { value: "Only with air resistance." },
  });
  fireEvent.click(screen.getByTestId("quiz-v2-dialogue-send"));
  // Exactly this, and nothing beside it: the draft IS the answer that is
  // posted, and the server's model refuses a field it does not know. A
  // `pending: true` set here once made every dialogue answer a 400.
  expect(onDraft).toHaveBeenCalledWith({
    transcript: [{ speaker: "student", text: "Only with air resistance." }],
  });
});

it("will not send an empty reply", () => {
  const onDraft = vi.fn();
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-dialogue-send"));
  expect(onDraft).not.toHaveBeenCalled();
});

it("says which turn the student is on", () => {
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-dialogue-turns")).toHaveTextContent(
    `Turn 1 of ${DIALOGUE_MAX_TURNS}`,
  );
});

it("stops at six turns and says why", () => {
  const transcript = Array.from({ length: DIALOGUE_MAX_TURNS }, (_, i) => ({
    speaker: "student",
    text: `turn ${i}`,
  }));
  render(<DialogueQuestion payload={DIALOGUE} draft={{ transcript }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-dialogue-send")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-dialogue-turns")).toHaveTextContent("all six turns");
});

it("names who said what for a screen reader", () => {
  const transcript = [
    { speaker: "persona", text: "Heavier falls faster." },
    { speaker: "student", text: "Not in a vacuum." },
  ];
  render(<DialogueQuestion payload={DIALOGUE} draft={{ transcript }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-turn-0")).toHaveTextContent("Sam:");
  expect(screen.getByTestId("quiz-v2-turn-1")).toHaveTextContent("You:");
});

it("hides the composer once the answer is in", () => {
  render(
    <DialogueQuestion
      payload={DIALOGUE}
      draft={{ transcript: [{ speaker: "student", text: "x" }] }}
      onDraft={vi.fn()}
      locked
    />,
  );
  expect(screen.queryByTestId("quiz-v2-dialogue-send")).toBeNull();
});

// ── registry ────────────────────────────────────────────────────────────────

it("routes every concept type to its own renderer", () => {
  for (const type of ["explain", "connect", "compare", "flaw", "dialogue"]) {
    expect(rendererFor(type).type).toBe(type);
  }
});

it("treats an empty grid as unanswerable", () => {
  expect(connectAnswered({ pairs: {} }, { left: [], right: [] })).toBe(false);
  expect(compareAnswered({ cells: {} }, { columns: [], rows: [] })).toBe(false);
});
