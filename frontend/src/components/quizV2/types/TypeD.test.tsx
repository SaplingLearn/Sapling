// @vitest-environment jsdom
/**
 * Visual types (Phase 3 step 8; spec §4.16–§4.21).
 *
 * Two things these tests are really about.
 *
 * **No question is drag-only** (§13 A135). Dragging fails on a phone, fails
 * with a screen reader, and fails for anyone whose hands are not steady —
 * and a student who gave up on question 7 cannot be given that back later.
 *
 * **A generated diagram is drawn from typed data and nothing else.** A model
 * writes that spec, so the renderer is tested as if the spec were hostile:
 * unknown shapes draw nothing, unknown colour tokens paint nothing, and a
 * path that is not M/L/Q/C/Z and numbers is refused — in the browser, not
 * only on the server.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { AI_DRAWN_LABEL, GeneratedDiagram, isSafePath, parseDiagram } from "./GeneratedDiagram";
import {
  HighlightQuestion,
  LabelQuestion,
  PositionQuestion,
  SequenceQuestion,
  SketchQuestion,
  SortQuestion,
  highlightAnswered,
  labelAnswered,
  positionAnswered,
  sequenceAnswered,
  sketchAnswered,
  sortAnswered,
  templateById,
  SKETCH_SHAPES,
} from "./TypeD";
import { rendererFor } from "./index";

afterEach(() => cleanup());

const SPEC = {
  viewbox: [200, 200],
  shapes: [
    { id: "body", kind: "ellipse", geometry: [100, 100, 80, 60], fill_token: "panel", stroke_token: "ink" },
  ],
  slots: [
    { id: "s1", x: 60, y: 40 },
    { id: "s2", x: 140, y: 40 },
    { id: "s3", x: 100, y: 160 },
  ],
};

// ── the generated diagram is drawn as data, never markup ────────────────────

it("parses a well-formed spec", () => {
  const spec = parseDiagram(SPEC);
  expect(spec?.shapes).toHaveLength(1);
  expect(spec?.slots).toHaveLength(3);
});

it("drops a shape kind it does not know rather than rendering it", () => {
  const spec = parseDiagram({
    ...SPEC,
    shapes: [...SPEC.shapes, { id: "x", kind: "script", geometry: [0, 0, 1, 1] }],
  });
  expect(spec?.shapes).toHaveLength(1);
});

it("refuses a spec with no drawable shape at all", () => {
  expect(parseDiagram({ ...SPEC, shapes: [{ kind: "foreignObject" }] })).toBeNull();
});

it("refuses a viewbox that is not two positive numbers", () => {
  expect(parseDiagram({ ...SPEC, viewbox: [0, 100] })).toBeNull();
  expect(parseDiagram({ ...SPEC, viewbox: ["wide", 100] })).toBeNull();
});

it("accepts only the path grammar the spec allows", () => {
  expect(isSafePath("M10 10 L20 20 Z")).toBe(true);
  expect(isSafePath("M10 10 C 20 20, 30 30, 40 40")).toBe(true);
  // Arcs take flag arguments, which is grammar we deliberately do not parse.
  expect(isSafePath("M10 10 A 5 5 0 0 1 20 20")).toBe(false);
  // Relative commands are excluded by §4.16.
  expect(isSafePath("m10 10 l20 20")).toBe(false);
  expect(isSafePath("M10 10 L20 20 url(#x)")).toBe(false);
  expect(isSafePath("")).toBe(false);
});

it("draws nothing for a path it refuses", () => {
  const spec = parseDiagram({
    ...SPEC,
    shapes: [{ id: "p", kind: "path", geometry: [], d: "m0 0 l1 1" }],
  })!;
  const { container } = render(<GeneratedDiagram spec={spec} />);
  expect(container.querySelectorAll("path[d]")).toHaveLength(1); // only the arrow marker
});

it("paints an unknown colour token as nothing rather than as the model's string", () => {
  const spec = parseDiagram({
    ...SPEC,
    shapes: [{ id: "r", kind: "rect", geometry: [0, 0, 10, 10], fill_token: "url(#evil)" }],
  })!;
  const { container } = render(<GeneratedDiagram spec={spec} />);
  const rect = container.querySelector("rect")!;
  expect(rect.getAttribute("class")).toContain("fill-none");
  expect(rect.getAttribute("class")).not.toContain("url");
});

it("says a diagram was drawn by us", () => {
  render(<GeneratedDiagram spec={parseDiagram(SPEC)!} />);
  expect(screen.getByTestId("quiz-v2-generated-diagram")).toHaveAttribute(
    "aria-label",
    AI_DRAWN_LABEL,
  );
});

// ── label (§4.16) ───────────────────────────────────────────────────────────

const LABEL = {
  diagram: { kind: "generated", spec: SPEC },
  slots: SPEC.slots,
  chips: ["Nucleus", "Membrane", "Cytoplasm"],
  drawn_by: "ai",
};

it("places a label in two steps rather than a drag", () => {
  // A135: two clicks, two taps, or two key presses — the same interaction
  // whatever the student is using.
  const onDraft = vi.fn();
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-chip-0"));
  fireEvent.click(screen.getByTestId("quiz-v2-slot-s2"));
  expect(onDraft).toHaveBeenCalledWith({ slots: { s2: 0 } });
});

it("says what it is holding", () => {
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-label-how")).toHaveTextContent("Drag a label");
  fireEvent.click(screen.getByTestId("quiz-v2-chip-1"));
  expect(screen.getByTestId("quiz-v2-label-how")).toHaveTextContent("Membrane");
});

it("takes a label back off a slot", () => {
  const onDraft = vi.fn();
  render(<LabelQuestion payload={LABEL} draft={{ slots: { s1: 0 } }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-slot-s1"));
  expect(onDraft).toHaveBeenCalledWith({ slots: {} });
});

it("tells a screen reader what each slot holds", () => {
  render(<LabelQuestion payload={LABEL} draft={{ slots: { s1: 0 } }} onDraft={vi.fn()} />);
  expect(screen.getByLabelText(/s1: Nucleus/)).toBeInTheDocument();
  expect(screen.getByLabelText(/s2: empty/)).toBeInTheDocument();
});

it("shows the AI-drawn tag on a generated diagram", () => {
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-ai-drawn")).toHaveTextContent(AI_DRAWN_LABEL);
});

it("does not show the AI-drawn tag on a curated one", () => {
  // A student should be able to trust that a library diagram is a library
  // diagram.
  render(
    <LabelQuestion
      payload={{ ...LABEL, diagram: { kind: "template", id: "animal_cell" }, drawn_by: "library" }}
      draft={null}
      onDraft={vi.fn()}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-ai-drawn")).toBeNull();
  expect(screen.getByTestId("quiz-v2-template-animal_cell")).toBeInTheDocument();
});

it("knows the twenty curated templates", () => {
  expect(templateById("animal_cell")?.name).toBe("Animal cell");
  expect(templateById("not_a_template")).toBeUndefined();
});

it("says so when the diagram cannot be drawn", () => {
  render(
    <LabelQuestion payload={{ ...LABEL, diagram: { kind: "generated", spec: {} } }} draft={null} onDraft={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-diagram-missing")).toHaveTextContent("report the question");
});

it("needs every slot filled", () => {
  expect(labelAnswered({ slots: { s1: 0, s2: 1 } }, LABEL)).toBe(false);
  expect(labelAnswered({ slots: { s1: 0, s2: 1, s3: 2 } }, LABEL)).toBe(true);
});

// ── sequence (§4.17) ────────────────────────────────────────────────────────

const SEQUENCE = { items: ["Prophase", "Metaphase", "Anaphase"] };

it("is answered from the moment it is shown", () => {
  // §4.17: the starting order IS an answer. A student who thinks it is
  // already right must be able to say so.
  expect(sequenceAnswered(null, SEQUENCE)).toBe(true);
  expect(sequenceAnswered(null, { items: [] })).toBe(false);
});

it("moves a row with a button, not only a drag", () => {
  const onDraft = vi.fn();
  render(<SequenceQuestion payload={SEQUENCE} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-sequence-down-0"));
  expect(onDraft).toHaveBeenCalledWith({ order: [1, 0, 2] });
});

it("names the move for a screen reader", () => {
  render(<SequenceQuestion payload={SEQUENCE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByLabelText('Move “Prophase” down')).toBeInTheDocument();
});

it("cannot move the ends off the list", () => {
  render(<SequenceQuestion payload={SEQUENCE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sequence-up-0")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-sequence-down-2")).toBeDisabled();
});

it("numbers the rows the way the student is asked to", () => {
  render(<SequenceQuestion payload={SEQUENCE} draft={{ order: [2, 0, 1] }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sequence-0")).toHaveTextContent("Anaphase");
});

// ── sketch (§4.18) ──────────────────────────────────────────────────────────

it("accepts a shape chosen without drawing", () => {
  // A135: pointer drawing is an enhancement. The shape is what §4.18
  // grades, so choosing it is an answer rather than a lesser one.
  expect(sketchAnswered({ shape: "line" })).toBe(true);
  expect(sketchAnswered({ strokes: [[0, 0]] })).toBe(true);
  expect(sketchAnswered(null)).toBe(false);
});

it("offers the shapes as buttons", () => {
  const onDraft = vi.fn();
  render(
    <SketchQuestion
      payload={{ axes: { y_label: "Rate", x_labels: ["0", "10"] } }}
      draft={null}
      onDraft={onDraft}
    />,
  );
  fireEvent.click(screen.getByTestId("quiz-v2-sketch-shape-curve"));
  expect(onDraft).toHaveBeenCalledWith({ shape: "curve" });
});

it("offers exactly the shapes the server can mark", () => {
  // `types/sketch.py` accepts `step|curve|line` and refuses anything else
  // with a 400, so a chip outside the list is a control that cannot answer.
  expect(SKETCH_SHAPES.map((shape) => shape.value).sort()).toEqual(["curve", "line", "step"]);
});

// ── sort (§4.19) ────────────────────────────────────────────────────────────

const SORT = { buckets: ["Prokaryote", "Eukaryote"], items: ["Bacteria", "Yeast", "Plant"] };

it("sorts in two steps rather than a drag", () => {
  const onDraft = vi.fn();
  render(<SortQuestion payload={SORT} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-sort-item-1"));
  fireEvent.click(screen.getByTestId("quiz-v2-bucket-1"));
  expect(onDraft).toHaveBeenCalledWith({ bucket_of: { "1": 1 } });
});

it("takes an item back out of a bucket", () => {
  const onDraft = vi.fn();
  render(<SortQuestion payload={SORT} draft={{ bucket_of: { "0": 0 } }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-sorted-0"));
  expect(onDraft).toHaveBeenCalledWith({ bucket_of: {} });
});

it("stops offering an item once it is sorted", () => {
  render(<SortQuestion payload={SORT} draft={{ bucket_of: { "0": 0 } }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-sort-item-0")).toBeNull();
  expect(screen.getByTestId("quiz-v2-sorted-0")).toBeInTheDocument();
});

it("needs every item sorted", () => {
  expect(sortAnswered({ bucket_of: { "0": 0, "1": 1 } }, SORT)).toBe(false);
  expect(sortAnswered({ bucket_of: { "0": 0, "1": 1, "2": 1 } }, SORT)).toBe(true);
});

it("counts bucket 0 as a real choice", () => {
  expect(sortAnswered({ bucket_of: { "0": 0, "1": 0, "2": 0 } }, SORT)).toBe(true);
});

// ── highlight (§4.20) ───────────────────────────────────────────────────────

const HIGHLIGHT = { sentences: ["First.", "Second.", "Third."] };

it("selects and unselects a span", () => {
  const onDraft = vi.fn();
  const { rerender } = render(
    <HighlightQuestion payload={HIGHLIGHT} draft={null} onDraft={onDraft} />,
  );
  fireEvent.click(screen.getByTestId("quiz-v2-span-1"));
  expect(onDraft).toHaveBeenCalledWith({ spans: [1] });
  rerender(<HighlightQuestion payload={HIGHLIGHT} draft={{ spans: [1] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-span-1"));
  expect(onDraft).toHaveBeenLastCalledWith({ spans: [] });
});

it("needs at least one span", () => {
  expect(highlightAnswered({ spans: [] })).toBe(false);
  expect(highlightAnswered({ spans: [0] })).toBe(true);
});

it("falls back to tokens when there are no sentences", () => {
  render(<HighlightQuestion payload={{ tokens: ["a", "b"] }} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-span-1")).toHaveTextContent("b");
});

// ── position (§4.21) ────────────────────────────────────────────────────────

const POSITION = { scale: { min_label: "Slow", max_label: "Fast" }, markers: ["Ant", "Horse"] };

it("uses a slider, which is already a keyboard control", () => {
  render(<PositionQuestion payload={POSITION} draft={null} onDraft={vi.fn()} />);
  const slider = screen.getByTestId("quiz-v2-position-0");
  expect(slider).toHaveAttribute("type", "range");
  expect(slider).toHaveAttribute("aria-label", "Ant on the scale");
});

it("records a marker as a fraction", () => {
  const onDraft = vi.fn();
  render(<PositionQuestion payload={POSITION} draft={null} onDraft={onDraft} />);
  fireEvent.change(screen.getByTestId("quiz-v2-position-0"), { target: { value: "25" } });
  expect(onDraft).toHaveBeenCalledWith({ positions: [0.25, -1] });
});

it("needs every marker actually moved", () => {
  // A slider sitting at its default is a marker the student has not placed.
  // Counting it would submit "all exactly in the middle" as a considered
  // answer.
  expect(positionAnswered({ positions: [0.25, -1] }, POSITION)).toBe(false);
  expect(positionAnswered({ positions: [0.25, 0.9] }, POSITION)).toBe(true);
});

it("shows a dash until a marker is placed", () => {
  render(<PositionQuestion payload={POSITION} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-position")).toHaveTextContent("—");
});

// ── registry ────────────────────────────────────────────────────────────────

it("routes every visual type to its own renderer", () => {
  for (const type of ["label", "sequence", "sketch", "sort", "highlight", "position"]) {
    expect(rendererFor(type).type).toBe(type);
  }
});

it("treats an empty visual payload as unanswerable", () => {
  expect(labelAnswered({ slots: {} }, { slots: [] })).toBe(false);
  expect(sortAnswered({ bucket_of: {} }, { items: [] })).toBe(false);
  expect(positionAnswered({ positions: [] }, { markers: [] })).toBe(false);
});

// ── dragging, with the keyboard path kept (handoff + A135) ──────────────────

it("drags a label onto a slot", () => {
  // "Drag labels onto the diagram" (handoff). Both paths call the same
  // mover, so they cannot drift.
  const onDraft = vi.fn();
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={onDraft} />);
  fireEvent.dragStart(screen.getByTestId("quiz-v2-chip-2"));
  const slot = screen.getByTestId("quiz-v2-slot-s1");
  fireEvent.dragOver(slot);
  fireEvent.drop(slot);
  expect(onDraft).toHaveBeenCalledWith({ slots: { s1: 2 } });
});

it("tells a student who cannot drag what else to do", () => {
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-label-how")).toHaveTextContent("or choose a label");
});

it("drags an item into a bucket", () => {
  const onDraft = vi.fn();
  render(<SortQuestion payload={SORT} draft={null} onDraft={onDraft} />);
  fireEvent.dragStart(screen.getByTestId("quiz-v2-sort-item-2"));
  const bucket = screen.getByTestId("quiz-v2-bucket-0");
  fireEvent.dragOver(bucket);
  fireEvent.drop(bucket);
  expect(onDraft).toHaveBeenCalledWith({ bucket_of: { "2": 0 } });
});

it("drags a card to a new place in the order", () => {
  const onDraft = vi.fn();
  render(<SequenceQuestion payload={SEQUENCE} draft={null} onDraft={onDraft} />);
  fireEvent.dragStart(screen.getByTestId("quiz-v2-sequence-0"));
  const row = screen.getByTestId("quiz-v2-sequence-2");
  fireEvent.dragOver(row);
  fireEvent.drop(row);
  expect(onDraft).toHaveBeenCalledWith({ order: [1, 2, 0] });
});

// ── sketch really draws (handoff: "Draw on the graph") ──────────────────────

function board() {
  const el = screen.getByTestId("quiz-v2-sketch-board");
  // jsdom gives every element a zero-sized box, so the component would
  // divide by zero and refuse the point. Give it a real one.
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0 }) as DOMRect;
  return el;
}

const AXES = { axes: { y_label: "Rate", x_labels: ["0", "10"] } };

it("records a drawn point", () => {
  const onDraft = vi.fn();
  render(<SketchQuestion payload={AXES} draft={null} onDraft={onDraft} />);
  fireEvent.pointerDown(board(), { clientX: 20, clientY: 80 });
  // y is measured UP from the bottom, the way a student reads a graph.
  expect(onDraft).toHaveBeenCalledWith({ strokes: [[0.2, 0.2]] });
});

it("extends the line only while the pointer is down", () => {
  const onDraft = vi.fn();
  render(<SketchQuestion payload={AXES} draft={{ strokes: [[0, 0]] }} onDraft={onDraft} />);
  fireEvent.pointerMove(board(), { clientX: 50, clientY: 50 });
  expect(onDraft).not.toHaveBeenCalled();
});

it("draws the line it has so far", () => {
  render(
    <SketchQuestion payload={AXES} draft={{ strokes: [[0, 0], [1, 1]] }} onDraft={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-sketch-line")).toBeInTheDocument();
});

it("lets a student clear a line they are unhappy with", () => {
  const onDraft = vi.fn();
  render(
    <SketchQuestion payload={AXES} draft={{ strokes: [[0, 0], [1, 1]] }} onDraft={onDraft} />,
  );
  fireEvent.click(screen.getByTestId("quiz-v2-sketch-clear"));
  expect(onDraft).toHaveBeenCalledWith({ strokes: [] });
});

it("still accepts the shape without any drawing", () => {
  render(<SketchQuestion payload={AXES} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sketch-shape-curve")).toBeInTheDocument();
  expect(sketchAnswered({ shape: "curve" })).toBe(true);
});
