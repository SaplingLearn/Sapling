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
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import type { Draft, TypeProps } from "./contract";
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
  expect(screen.getByTestId("quiz-v2-connect-how")).toHaveTextContent("Select an item, then its match");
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
  // The house select, not a native one: a button that opens a listbox.
  const cell = screen.getByTestId("quiz-v2-cell-0-0");
  expect(cell.tagName).toBe("BUTTON");
  expect(cell).toHaveAccessibleName(/Mitosis.*Divisions|Divisions.*Mitosis|Choose/);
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
  // fix first invites a paragraph that cannot earn anything. The box is on
  // screen from the start, unavailable, so picking a line moves nothing.
  const { rerender } = render(<FlawQuestion payload={FLAW} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toHaveAttribute("placeholder", "Choose the wrong line first");
  rerender(<FlawQuestion payload={FLAW} draft={{ line: 0 }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toBeEnabled();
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

// ── the look of the states (slice 4) ────────────────────────────────────────

const PAIRED = { pairs: { "0": 1, "1": 0 } };

it("draws a line and a dot for each pair the student made", () => {
  render(<ConnectQuestion payload={CONNECT} draft={PAIRED} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-connect-line-0")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-connect-line-1")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-connect-left-0")).toHaveAttribute("data-paired", "true");
});

it("locks every connect key while checking and marks none (try again shows no key)", () => {
  render(<ConnectQuestion payload={CONNECT} draft={PAIRED} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-connect-left-0")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-connect-right-0")).toBeDisabled();
  for (const id of ["left-0", "left-1", "right-0", "right-1"]) {
    expect(screen.getByTestId(`quiz-v2-connect-${id}`)).toHaveAttribute("data-mark", "none");
  }
  expect(screen.getByTestId("quiz-v2-connect-line-0")).toHaveAttribute("data-mark", "none");
  expect(screen.queryByRole("img")).toBeNull();
});

it("marks right pairs green and wrong ones coral, keys and lines both, on the final Check", () => {
  render(
    <ConnectQuestion
      payload={CONNECT}
      draft={PAIRED}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "partial", parts: { "0": true, "1": false } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-connect-left-0")).toHaveAttribute("data-mark", "right");
  expect(screen.getByTestId("quiz-v2-connect-left-1")).toHaveAttribute("data-mark", "wrong");
  // The match key takes its pair's mark: left 0 is paired with right 1.
  expect(screen.getByTestId("quiz-v2-connect-right-1")).toHaveAttribute("data-mark", "right");
  expect(screen.getByTestId("quiz-v2-connect-right-0")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-connect-line-1")).toHaveAttribute("data-mark", "wrong");
});

const COMPARE_CELLS = { cells: [[0, 1], [1, 0]] };
const COMPARE_OPTS = { ...COMPARE, cell_options: ["One", "Two"] };

it("locks every compare cell while checking and marks none", () => {
  render(<CompareQuestion payload={COMPARE_OPTS} draft={COMPARE_CELLS} onDraft={vi.fn()} locked />);
  for (const cell of ["0-0", "0-1", "1-0", "1-1"]) {
    expect(screen.getByTestId(`quiz-v2-cell-${cell}`)).toBeDisabled();
    expect(screen.getByTestId(`quiz-v2-cell-${cell}-box`)).toHaveAttribute("data-mark", "none");
  }
  expect(screen.queryByRole("img")).toBeNull();
});

it("marks each compare cell with a check or a cross on the final Check", () => {
  render(
    <CompareQuestion
      payload={COMPARE_OPTS}
      draft={COMPARE_CELLS}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "partial", parts: { "0.0": true, "0.1": false, "1.0": true, "1.1": true } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-cell-0-0-box")).toHaveAttribute("data-mark", "right");
  expect(screen.getByTestId("quiz-v2-cell-0-1-box")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getAllByRole("img", { name: "Correct" })).toHaveLength(3);
  expect(screen.getAllByRole("img", { name: "Incorrect" })).toHaveLength(1);
});

it("holds an explanation to 2,000 characters", () => {
  const onDraft = vi.fn();
  render(<ExplainQuestion payload={{}} draft={null} onDraft={onDraft} />);
  fireEvent.change(screen.getByTestId("quiz-v2-explain-input"), {
    target: { value: "c".repeat(2100) },
  });
  expect(onDraft).toHaveBeenCalledWith({ text: "c".repeat(2000) });
});

it("shows an explanation as left, with no rubric, until the final Check", () => {
  render(
    <ExplainQuestion payload={{}} draft={{ text: "It just happens randomly." }} onDraft={vi.fn()} locked />,
  );
  expect(screen.getByTestId("quiz-v2-explain-input")).toHaveAttribute("readonly");
  expect(screen.getByTestId("quiz-v2-explain-input")).toHaveAttribute("data-mark", "none");
  expect(screen.queryByTestId("quiz-v2-explain-rubric")).toBeNull();
});

it("marks a wrong explanation and shows the rubric met and unmet", () => {
  render(
    <ExplainQuestion
      payload={{}}
      draft={{ text: "It just happens randomly." }}
      onDraft={vi.fn()}
      locked
      result={{
        outcome: "wrong",
        parts: { c1: true, c2: false },
        key: {
          rubric: [
            { id: "c1", criterion: "Says DNA is swapped", weight: 0.5 },
            { id: "c2", criterion: "Links it to siblings", weight: 0.5 },
          ],
        },
      }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-explain-input")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-explain-rubric-0")).toHaveAttribute("data-met", "true");
  expect(screen.getByTestId("quiz-v2-explain-rubric-1")).toHaveAttribute("data-met", "false");
  // Each criterion's mark stands in its own column.
  expect(screen.getByTestId("quiz-v2-explain-rubric-0").querySelector("span")).not.toBeNull();
});

it("holds no column of marks for a rubric the grader marked nothing on", () => {
  render(
    <ExplainQuestion
      payload={{}}
      draft={{ text: "It just happens randomly." }}
      onDraft={vi.fn()}
      locked
      result={{
        outcome: "wrong",
        key: {
          rubric: [
            { id: "c1", criterion: "Says DNA is swapped", weight: 0.5 },
            { id: "c2", criterion: "Links it to siblings", weight: 0.5 },
          ],
        },
      }}
    />,
  );
  // An empty slot before every line pushed the criteria in from "Rubric".
  const row = screen.getByTestId("quiz-v2-explain-rubric-0");
  expect(row).toHaveAttribute("data-met", "unknown");
  expect(row).toHaveTextContent("Says DNA is swapped");
  expect(row.querySelector("span")).toBeNull();
});

const FLAW_LINES = { lines: ["Line one", "Line two", "Line three"] };

it("locks the flaw lines and shows the student's pick, nothing else, on a try-again", () => {
  render(<FlawQuestion payload={FLAW_LINES} draft={{ line: 0, fix: "x" }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-flaw-lines-option-0")).toHaveAttribute("data-state", "selected");
  expect(screen.getByTestId("quiz-v2-flaw-lines-option-1")).toHaveAttribute("data-state", "default");
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toHaveAttribute("readonly");
  expect(screen.queryByRole("img")).toBeNull();
});

it("marks the wrong line green and the student's pick coral on the final Check", () => {
  render(
    <FlawQuestion
      payload={FLAW_LINES}
      draft={{ line: 0, fix: "It starts earlier." }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { wrong_line: 1 } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-flaw-lines-option-0")).toHaveAttribute("data-state", "chosen-wrong");
  expect(screen.getByTestId("quiz-v2-flaw-lines-option-1")).toHaveAttribute("data-state", "correct");
  expect(screen.getByTestId("quiz-v2-flaw-fix-input")).toHaveAttribute("data-mark", "wrong");
});

it("picks a flaw line with the arrow keys", () => {
  const onDraft = vi.fn();
  render(<FlawQuestion payload={FLAW_LINES} draft={null} onDraft={onDraft} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-flaw-lines"), { key: "ArrowDown" });
  expect(onDraft).toHaveBeenCalledWith({ line: 1 });
});

it("sends a dialogue reply on Enter and keeps Enter from reaching the session", () => {
  const onDraft = vi.fn();
  const window$ = vi.fn();
  window.addEventListener("keydown", window$);
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} />);
  const box = screen.getByTestId("quiz-v2-dialogue-reply-input");
  fireEvent.change(box, { target: { value: "Not in a vacuum." } });
  fireEvent.keyDown(box, { key: "Enter" });
  window.removeEventListener("keydown", window$);
  expect(onDraft).toHaveBeenCalledWith({
    transcript: [{ speaker: "student", text: "Not in a vacuum." }],
  });
  expect(window$).not.toHaveBeenCalled();
});

it("writes a new line on Shift+Enter instead of sending", () => {
  const onDraft = vi.fn();
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} />);
  const box = screen.getByTestId("quiz-v2-dialogue-reply-input");
  fireEvent.change(box, { target: { value: "one" } });
  fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
  expect(onDraft).not.toHaveBeenCalled();
});

it("puts the student's turns on the right in the card and the classmate's on the left", () => {
  render(
    <DialogueQuestion
      payload={DIALOGUE}
      draft={{ transcript: [{ speaker: "student", text: "Hi" }, { speaker: "persona", text: "Why?" }] }}
      onDraft={vi.fn()}
      locked
    />,
  );
  expect(screen.getByTestId("quiz-v2-turn-0")).toHaveAttribute("data-role", "student");
  expect(screen.getByTestId("quiz-v2-turn-1")).toHaveAttribute("data-role", "persona");
  expect(screen.queryByTestId("quiz-v2-dialogue-reply-input")).toBeNull();
});

// ── dialogue: the classmate answers (§4.15, handoff §9.1) ───────────────────

const sendLine = (text: string) => {
  fireEvent.change(screen.getByTestId("quiz-v2-dialogue-reply-input"), { target: { value: text } });
  fireEvent.click(screen.getByTestId("quiz-v2-dialogue-send"));
};

/** A parent that holds the draft, as the session does. */
function Held({ onAsk, locked }: { onAsk: NonNullable<TypeProps["onAsk"]>; locked?: boolean }) {
  const [draft, setDraft] = React.useState<Draft>(null);
  return (
    <DialogueQuestion payload={DIALOGUE} draft={draft} onDraft={setDraft} onAsk={onAsk} locked={locked} />
  );
}

it("asks the classmate for a reply and adds it to the thread", async () => {
  const onAsk = vi.fn().mockResolvedValue("But why does the air matter?");
  render(<Held onAsk={onAsk} />);
  sendLine("Only with air resistance.");
  expect(onAsk).toHaveBeenCalledWith("Only with air resistance.", []);
  expect(screen.getByTestId("quiz-v2-dialogue-typing")).toBeInTheDocument();
  expect(await screen.findByText("But why does the air matter?")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-dialogue-typing")).not.toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-turn-1")).toHaveAttribute("data-role", "persona");
});

it("puts the student's line in the answer before the classmate replies", () => {
  // Their line is the answer. It has to be there if they press Check first.
  const onDraft = vi.fn();
  const onAsk = vi.fn(() => new Promise<string>(() => {}));
  render(<DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} onAsk={onAsk} />);
  sendLine("Only with air resistance.");
  expect(onDraft).toHaveBeenCalledWith({
    transcript: [{ speaker: "student", text: "Only with air resistance." }],
  });
});

it("holds the next line until the classmate has answered", () => {
  const onAsk = vi.fn(() => new Promise<string>(() => {}));
  render(<Held onAsk={onAsk} />);
  sendLine("First.");
  sendLine("Second.");
  expect(onAsk).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("quiz-v2-dialogue-send")).toBeDisabled();
});

it("sends the conversation so far with each turn", async () => {
  const onAsk = vi.fn().mockResolvedValue("Why?");
  render(<Held onAsk={onAsk} />);
  sendLine("First.");
  await screen.findByText("Why?");
  sendLine("Second.");
  expect(onAsk).toHaveBeenLastCalledWith("Second.", [
    { speaker: "student", text: "First." },
    { speaker: "persona", text: "Why?" },
  ]);
});

it("keeps the student's line when no reply comes back", async () => {
  const onAsk = vi.fn().mockRejectedValue(new Error("offline"));
  render(<Held onAsk={onAsk} />);
  sendLine("Only with air resistance.");
  await waitFor(() =>
    expect(screen.queryByTestId("quiz-v2-dialogue-typing")).not.toBeInTheDocument());
  expect(screen.getByTestId("quiz-v2-turn-0")).toHaveTextContent("Only with air resistance.");
  expect(screen.queryByTestId("quiz-v2-turn-1")).not.toBeInTheDocument();
});

it("drops a reply that arrives after the answer was checked", async () => {
  let answer: (text: string) => void = () => {};
  const onAsk = vi.fn(() => new Promise<string>((resolve) => { answer = resolve; }));
  const onDraft = vi.fn();
  const first = { transcript: [{ speaker: "student", text: "Line." }] };
  const view = render(
    <DialogueQuestion payload={DIALOGUE} draft={null} onDraft={onDraft} onAsk={onAsk} />);
  sendLine("Line.");
  view.rerender(
    <DialogueQuestion payload={DIALOGUE} draft={first} onDraft={onDraft} onAsk={onAsk} locked />);
  answer("Too late.");
  await waitFor(() => expect(onAsk).toHaveBeenCalled());
  await Promise.resolve();
  expect(onDraft).toHaveBeenCalledTimes(1);
});
