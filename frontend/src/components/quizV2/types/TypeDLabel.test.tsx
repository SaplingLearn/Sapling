// @vitest-environment jsdom
/**
 * Label: the figure (spec §4.16).
 *
 * A `label` question is its diagram, and for a while it was served without
 * one: a concept a curated template named got a frame with numbered pins on
 * it and nothing drawn. These tests hold the three things that stop that:
 *
 * - a diagram is drawn from its shapes, and a spec with nothing drawable is
 *   not a diagram (`parseDiagram` answers `null`);
 * - with no diagram there is no frame and no pin, only the slots and a note;
 * - a pin is laid over the figure at the slot's own place and keeps one size,
 *   whatever units the drawing uses.
 *
 * The interaction (hold a label, choose its place) is tested in
 * `TypeD.test.tsx`.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import FIXTURES from "./houseContract.fixtures.json";
import { GeneratedDiagram, drawable, leaderTo, parseDiagram, placeOn, type Shape } from "./GeneratedDiagram";
import { LabelQuestion } from "./TypeDLabel";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The backend's own `label` fixture: a drawn diagram, three slots, four chips. */
const SERVED = FIXTURES.items.label.payload as unknown as Record<string, unknown>;
const KEY = FIXTURES.items.label.key;

const SPEC = {
  viewbox: [400, 300],
  shapes: [{ id: "body", kind: "ellipse", geometry: [200, 150, 120, 90], fill_token: "panel", stroke_token: "ink" }],
  slots: [
    { id: "s1", x: 100, y: 75 },
    { id: "s2", x: 300, y: 75 },
    { id: "s3", x: 200, y: 240 },
  ],
};

const LABEL = {
  diagram: { kind: "generated", spec: SPEC },
  slots: SPEC.slots,
  chips: ["Nucleus", "Membrane", "Cytoplasm"],
  drawn_by: "ai",
};

const shape = (over: Partial<Shape>): Shape => ({
  id: "x",
  kind: "rect",
  geometry: [0, 0, 10, 10],
  d: null,
  fill_token: "none",
  stroke_token: "ink",
  ...over,
});

// ── what counts as a drawing ────────────────────────────────────────────────

it("draws the fixture a student is served", () => {
  const spec = parseDiagram((SERVED.diagram as { spec: unknown }).spec)!;
  expect(spec.shapes.length).toBeGreaterThan(5);
  const { container } = render(<GeneratedDiagram spec={spec} />);
  const drawn = container.querySelectorAll("svg > ellipse, svg > line, svg > path, svg > rect, svg > polygon");
  const leaders = container.querySelectorAll('[data-testid^="quiz-v2-leader-"]');
  // Every shape, and a line from each pin to its part.
  expect(drawn).toHaveLength(spec.shapes.length + leaders.length);
  expect(leaders).toHaveLength(spec.slots.length);
});

it("draws a shape only when there is something to draw", () => {
  expect(drawable(shape({}))).toBe(true);
  // Too few numbers, no size, no length.
  expect(drawable(shape({ geometry: [0, 0, 10] }))).toBe(false);
  expect(drawable(shape({ geometry: [0, 0, 0, 10] }))).toBe(false);
  expect(drawable(shape({ kind: "ellipse", geometry: [5, 5, 4, 0] }))).toBe(false);
  expect(drawable(shape({ kind: "line", geometry: [5, 5, 5, 5] }))).toBe(false);
  expect(drawable(shape({ kind: "polygon", geometry: [0, 0, 10, 0, 5] }))).toBe(false);
  // A path the grammar refuses, and one that moves without drawing.
  expect(drawable(shape({ kind: "path", geometry: [], d: "m0 0 l1 1" }))).toBe(false);
  expect(drawable(shape({ kind: "path", geometry: [], d: "M0 0" }))).toBe(false);
  expect(drawable(shape({ kind: "path", geometry: [], d: "M0 0 L10 10" }))).toBe(true);
  // Neither fill nor stroke: invisible. A line has no inside to fill.
  expect(drawable(shape({ stroke_token: "none" }))).toBe(false);
  expect(drawable(shape({ stroke_token: "none", fill_token: "panel" }))).toBe(true);
  expect(drawable(shape({ kind: "line", stroke_token: "none", fill_token: "panel" }))).toBe(false);
});

it("is not a diagram when no shape can be drawn", () => {
  expect(parseDiagram({ ...SPEC, shapes: [] })).toBeNull();
  expect(parseDiagram({ ...SPEC, shapes: [{ id: "r", kind: "rect", geometry: [0, 0] }] })).toBeNull();
  expect(parseDiagram({ ...SPEC, shapes: [{ id: "r", kind: "rect", geometry: [0, 0, "wide", 10] }] })).toBeNull();
  expect(
    parseDiagram({ ...SPEC, shapes: [{ id: "r", kind: "rect", geometry: [0, 0, 5, 5], stroke_token: "none" }] }),
  ).toBeNull();
});

it("keeps the shapes it can draw and leaves out the ones it cannot", () => {
  const spec = parseDiagram({
    ...SPEC,
    shapes: [...SPEC.shapes, { id: "flat", kind: "rect", geometry: [0, 0, 0, 0] }],
  });
  expect(spec?.shapes.map((s) => s.id)).toEqual(["body"]);
});

// ── the figure in the card ──────────────────────────────────────────────────

it("fills its box at the diagram's own aspect ratio", () => {
  render(<GeneratedDiagram spec={parseDiagram(SPEC)!} />);
  const svg = screen.getByTestId("quiz-v2-generated-diagram");
  expect(svg.getAttribute("viewBox")).toBe("0 0 400 300");
  expect(svg.getAttribute("class")).toContain("size-full");
  const frame = svg.parentElement!;
  expect(frame.style.aspectRatio).toBe("400 / 300");
  expect(frame.className).toContain("w-full");
});

it("keeps a stroke's width whatever the figure is scaled to", () => {
  const { container } = render(<GeneratedDiagram spec={parseDiagram(SPEC)!} />);
  expect(container.querySelector("ellipse")?.getAttribute("vector-effect")).toBe("non-scaling-stroke");
});

it("paints with token classes, never a colour of the model's", () => {
  const { container } = render(<GeneratedDiagram spec={parseDiagram(SPEC)!} />);
  const ellipse = container.querySelector("ellipse")!;
  expect(ellipse.getAttribute("class")).toBe("fill-bg-panel stroke-text");
  expect(ellipse.getAttribute("fill")).toBeNull();
  expect(ellipse.getAttribute("stroke")).toBeNull();
  expect(ellipse.getAttribute("style")).toBeNull();
});

// ── a pin says which part it names ───────────────────────────────────────────

it("ends a pin's line on the shape, at the point nearest the pin", () => {
  expect(leaderTo(shape({ geometry: [100, 100, 50, 40] }), 60, 120)).toEqual([100, 120]);
  expect(leaderTo(shape({ geometry: [100, 100, 50, 40] }), 200, 200)).toEqual([150, 140]);
  expect(leaderTo(shape({ kind: "ellipse", geometry: [200, 150, 100, 50] }), 400, 150)).toEqual([300, 150]);
  expect(leaderTo(shape({ kind: "line", geometry: [0, 100, 200, 100] }), 50, 40)).toEqual([50, 100]);
  expect(leaderTo(shape({ kind: "line", geometry: [0, 100, 200, 100] }), 260, 40)).toEqual([200, 100]);
  expect(leaderTo(shape({ kind: "polygon", geometry: [0, 0, 100, 0, 100, 100, 0, 100] }), 150, 50)).toEqual([100, 50]);
  expect(leaderTo(shape({ kind: "path", geometry: [], d: "M10 10 L110 10 L110 60" }), 60, 40)).toEqual([60, 10]);
});

it("draws no line for a pin that already sits on its shape", () => {
  expect(leaderTo(shape({ geometry: [100, 100, 50, 40] }), 120, 120)).toBeNull();
  expect(leaderTo(shape({ kind: "ellipse", geometry: [200, 150, 100, 50] }), 210, 160)).toBeNull();
  expect(leaderTo(shape({ kind: "polygon", geometry: [0, 0, 100, 0, 100, 100, 0, 100] }), 50, 50)).toBeNull();
});

it("draws no line to a shape it would not draw", () => {
  expect(leaderTo(shape({ geometry: [100, 100, 0, 0] }), 10, 10)).toBeNull();
  expect(leaderTo(shape({ kind: "path", geometry: [], d: "M0 0 A5 5 0 0 1 9 9" }), 10, 10)).toBeNull();
});

it("joins each pin to the shape its slot is anchored to", () => {
  const spec = {
    ...SPEC,
    slots: [
      { id: "s1", x: 30, y: 30, anchor_shape_id: "body" },
      { id: "s2", x: 200, y: 150, anchor_shape_id: "body" },
      { id: "s3", x: 380, y: 280, anchor_shape_id: "nothing" },
    ],
  };
  render(<GeneratedDiagram spec={parseDiagram(spec)!} />);
  const line = screen.getByTestId("quiz-v2-leader-s1");
  expect(line.getAttribute("x1")).toBe("30");
  expect(line.getAttribute("y1")).toBe("30");
  // It ends on the ellipse's outline, between the pin and the centre.
  expect(Number(line.getAttribute("x2"))).toBeGreaterThan(80);
  expect(Number(line.getAttribute("x2"))).toBeLessThan(200);
  expect(line.getAttribute("class")).toBe("stroke-text-dim");
  expect(line.getAttribute("vector-effect")).toBe("non-scaling-stroke");
  // On the shape already, and anchored to nothing: no line for either.
  expect(screen.queryByTestId("quiz-v2-leader-s2")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-leader-s3")).toBeNull();
});

it("joins every pin of the served fixture to a part", () => {
  render(<LabelQuestion payload={SERVED} draft={null} onDraft={vi.fn()} />);
  for (const id of ["s1", "s2", "s3"]) expect(screen.getByTestId(`quiz-v2-leader-${id}`)).toBeTruthy();
});

it("places a point by its share of the diagram, held at the edges", () => {
  const spec = parseDiagram(SPEC)!;
  expect(placeOn(spec, 100, 75)).toEqual({ left: "25%", top: "25%" });
  expect(placeOn(spec, 400, 0)).toEqual({ left: "100%", top: "0%" });
  expect(placeOn(spec, 900, -20)).toEqual({ left: "100%", top: "0%" });
});

// ── the pins ────────────────────────────────────────────────────────────────

it("lays a numbered pin over the figure at each slot's own place", () => {
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  const frame = screen.getByTestId("quiz-v2-generated-diagram").parentElement!;
  const pins = ["s1", "s2", "s3"].map((id) => screen.getByTestId(`quiz-v2-pin-${id}`));
  expect(pins.map((pin) => pin.textContent)).toEqual(["1", "2", "3"]);
  for (const pin of pins) expect(pin.parentElement).toBe(frame);
  expect(pins[0].style.left).toBe("25%");
  expect(pins[0].style.top).toBe("25%");
  expect(pins[2].style.left).toBe("50%");
  expect(pins[2].style.top).toBe("80%");
});

it("draws a pin at one size, not in the figure's units", () => {
  // 28px (`size-7`) whatever the viewbox: a pin drawn inside the SVG was
  // 19px on a phone, and a few pixels on a diagram with a large viewbox.
  for (const viewbox of [[200, 150], [400, 300], [1200, 900]]) {
    const scale = viewbox[0] / 400;
    const spec = {
      viewbox,
      shapes: [{ id: "body", kind: "rect", geometry: [0, 0, viewbox[0], viewbox[1]] }],
      slots: SPEC.slots.map((s) => ({ ...s, x: s.x * scale, y: s.y * scale })),
    };
    render(<LabelQuestion payload={{ ...LABEL, diagram: { kind: "generated", spec }, slots: spec.slots }} draft={null} onDraft={vi.fn()} />);
    const pin = screen.getByTestId("quiz-v2-pin-s1");
    expect(pin.tagName).toBe("BUTTON");
    expect(pin.className).toContain("size-7");
    expect(pin.style.left).toBe("25%");
    cleanup();
  }
});

it("keeps the pins out of the tab order and away from a screen reader", () => {
  // The slot beside the figure is the control; a pin is a second way to
  // reach it with a pointer.
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  const pin = screen.getByTestId("quiz-v2-pin-s1");
  expect(pin).toHaveAttribute("tabindex", "-1");
  expect(pin).toHaveAttribute("aria-hidden", "true");
});

it("places the held label on a pin, as on its slot", () => {
  const onDraft = vi.fn();
  render(<LabelQuestion payload={LABEL} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-chip-2"));
  fireEvent.click(screen.getByTestId("quiz-v2-pin-s3"));
  expect(onDraft).toHaveBeenCalledWith({ slots: { s3: 2 } });
});

it("locks the pins with the question", () => {
  const onDraft = vi.fn();
  render(<LabelQuestion payload={LABEL} draft={{ slots: { s1: 0 } }} onDraft={onDraft} locked />);
  const pin = screen.getByTestId("quiz-v2-pin-s1");
  expect(pin).toBeDisabled();
  fireEvent.click(pin);
  expect(onDraft).not.toHaveBeenCalled();
});

it("marks a pin with its slot's verdict once the answer is final", () => {
  render(
    <LabelQuestion
      payload={SERVED}
      draft={FIXTURES.items.label.wrong}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: KEY } as never}
    />,
  );
  for (const id of Object.keys(KEY.slots)) {
    expect(screen.getByTestId(`quiz-v2-pin-${id}`).className).toContain("bg-state-struggle");
  }
});

// ── never an empty box ──────────────────────────────────────────────────────

const SHAPELESS: [string, unknown][] = [
  ["a template, which carries no drawing", { kind: "template", id: "cell_membrane" }],
  ["a spec with no shapes", { kind: "generated", spec: { ...SPEC, shapes: [] } }],
  ["a spec whose shapes cannot be drawn", { kind: "generated", spec: { ...SPEC, shapes: [{ id: "r", kind: "rect", geometry: [1] }] } }],
  ["a spec with no viewbox", { kind: "generated", spec: { ...SPEC, viewbox: [0, 0] } }],
  ["no diagram at all", undefined],
];

it.each(SHAPELESS)("shows the slots and a note, not a frame, for %s", (_name, diagram) => {
  const onDraft = vi.fn();
  render(<LabelQuestion payload={{ ...LABEL, diagram }} draft={null} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-diagram-missing")).toHaveTextContent("This diagram could not be drawn.");
  // No figure, and no pin with nothing under it.
  expect(screen.queryByTestId("quiz-v2-generated-diagram")).toBeNull();
  expect(document.querySelector("svg")).toBeNull();
  expect(document.querySelector('[data-testid^="quiz-v2-pin-"]')).toBeNull();
  expect(screen.queryByTestId("quiz-v2-ai-drawn")).toBeNull();
  // The question can still be answered from the slots.
  fireEvent.click(screen.getByTestId("quiz-v2-chip-1"));
  fireEvent.click(screen.getByTestId("quiz-v2-slot-s2"));
  expect(onDraft).toHaveBeenCalledWith({ slots: { s2: 1 } });
});

it("says so in the console in development, and only there", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  render(<LabelQuestion payload={{ ...LABEL, diagram: { kind: "template", id: "heart" } }} draft={null} onDraft={vi.fn()} />);
  expect(warn).not.toHaveBeenCalled();
  cleanup();

  vi.stubEnv("NODE_ENV", "development");
  render(<LabelQuestion payload={{ ...LABEL, diagram: { kind: "template", id: "heart" } }} draft={null} onDraft={vi.fn()} />);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain("no drawable diagram");
  cleanup();

  render(<LabelQuestion payload={LABEL} draft={null} onDraft={vi.fn()} />);
  expect(warn).toHaveBeenCalledTimes(1);
});
