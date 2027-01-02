// @vitest-environment jsdom
/** A part of a chart opens a card that names and colours it, on the chart and in the note. */
import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { ChartKind } from "@/lib/notes/charts";
import { graphHTML, useNoteGraphs } from "@/lib/notes/useNoteGraphs";
import { ChartCard, useChartCard } from "./ChartCard";

const onChange = vi.fn();
const commit = vi.fn();
const track = vi.fn(() => commit);

function Note({ kind, readOnly = false }: { kind: ChartKind | "fn"; readOnly?: boolean }) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const card = useChartCard({ readOnly, onChange, track });
  useNoteGraphs({ rootRef, readOnly, onChange, track, onPart: card.show, onDrag: card.follow });
  const [html] = React.useState({ __html: graphHTML({ kind }) });
  return (
    <>
      <div ref={rootRef} data-notes="" data-testid="note" contentEditable={!readOnly} suppressContentEditableWarning dangerouslySetInnerHTML={html} />
      <ChartCard card={card} />
    </>
  );
}

beforeAll(() => {
  globalThis.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent;
});
afterEach(() => { cleanup(); onChange.mockReset(); commit.mockReset(); track.mockClear(); });

const part = (key: string) => screen.getByTestId("note").querySelector(`[data-key="${key}"]`)!;
const press = (el: Element, to = { clientX: 10, clientY: 10 }) => {
  // The drawing has the pointer until it is let go: what was pressed is redrawn.
  const svg = el.closest("svg")!;
  fireEvent.pointerDown(el, { clientX: 10, clientY: 10 });
  fireEvent.pointerMove(svg, to);
  fireEvent.pointerUp(svg, to);
};
const box = (name: string) => within(screen.getByRole("dialog")).getByRole("textbox", { name });

describe("a chart's card", () => {
  it("labels and colours the bar that was clicked", async () => {
    render(<Note kind="bar" />);
    press(part("row-1"));
    fireEvent.change(box("Label"), { target: { value: "Tuesday" } });
    await userEvent.click(screen.getByRole("button", { name: "Blue" }));
    expect(screen.getByRole("button", { name: "Blue" })).toHaveAttribute("aria-pressed", "true");
    expect(part("row-1")).toHaveAttribute("fill", "var(--c-sky)");
    expect(part("row-1").getAttribute("aria-label")).toContain("Tuesday: 5");
    expect(onChange).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Color all bars" }));
    expect(part("row-4")).toHaveAttribute("fill", "var(--c-sky)");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("shows what a drag made of the slice while it is open, and types over that", () => {
    render(<Note kind="pie" />);
    const list = () => [...screen.getByTestId("note").querySelectorAll<HTMLInputElement>(".ch-v")].map(v => v.value);
    fireEvent.click(part("row-0"));
    const [before] = list();
    expect(box("Value")).toHaveValue(before);
    const handle = screen.getByTestId("note").querySelector(".pie-h")!;
    const svg = handle.closest("svg")!;
    fireEvent.pointerDown(handle, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(svg, { clientX: 10, clientY: 300 });
    expect(list()[0]).not.toBe(before);
    expect(box("Value")).toHaveValue(list()[0]);
    fireEvent.pointerUp(svg, { clientX: 10, clientY: 300 });
    expect(box("Value")).toHaveValue(list()[0]);
    // The card's step, then the drag's; and the card's next one has begun.
    expect([commit.mock.calls.length, track.mock.calls.length]).toEqual([2, 3]);
    fireEvent.change(box("Value"), { target: { value: `${list()[0]}5` } });
    expect(box("Value")).toHaveValue(list()[0]);
  });

  it("names an axis, and Enter finishes", async () => {
    render(<Note kind="scatter" />);
    fireEvent.click(part("x"));
    await userEvent.clear(box("Horizontal axis"));
    await userEvent.type(box("Horizontal axis"), "Time{Enter}");
    expect(part("x").textContent).toBe("Time");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("labels one dot, whose place goes by the axis names", async () => {
    render(<Note kind="scatter" />);
    press(part("row-2"));
    expect(box("Hours")).toHaveValue("3");
    expect(box("Score")).toHaveValue("70");
    await userEvent.type(box("Label"), "Midterm");
    expect(screen.getByTestId("note").textContent).toContain("Midterm");
  });

  it("deletes a slice", async () => {
    render(<Note kind="pie" />);
    fireEvent.click(part("row-0"));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByTestId("note").querySelectorAll(".ch-row")).toHaveLength(3);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens from the keyboard", () => {
    render(<Note kind="line" />);
    fireEvent.keyDown(part("row-0"), { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "Point" })).toBeInTheDocument();
  });

  it("shows only colours from the row's own dot", () => {
    render(<Note kind="bar" />);
    fireEvent.click(screen.getByRole("button", { name: "Color of Mon" }));
    expect(screen.getByRole("button", { name: "Green" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("dialog").querySelector("input")).toBeNull();
  });

  it("asks for a name for the bar the + adds", () => {
    render(<Note kind="bar" />);
    fireEvent.click(screen.getByRole("button", { name: "Add a bar" }));
    expect(box("Label")).toHaveValue("Bar 6");
  });

  it("stays shut after a drag, and in a finished note", () => {
    const { unmount } = render(<Note kind="bar" />);
    press(part("row-0"), { clientX: 10, clientY: 60 });
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    render(<Note kind="bar" readOnly />);
    expect(screen.getByTestId("note").querySelector("[data-key], .ch-empty")).toBeNull();
  });

  it("begins an undo step of its own for each pull, a function's view included", () => {
    render(<Note kind="fn" />);
    const plot = screen.getByTestId("note").querySelector(".pl-svg")!;
    press(plot.querySelector(".pl-drag")!, { clientX: 40, clientY: 40 });
    press(plot, { clientX: 40, clientY: 40 });
    expect([track.mock.calls.length, commit.mock.calls.length]).toEqual([2, 2]);
  });
});
