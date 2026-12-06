// @vitest-environment jsdom
import { describe, expect, it, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DiagramView, cellsChanged, cheapest, numberedFromRight, tableOf } from "./DiagramView";
import { LESSON_COPY } from "./lessonCopy";
import type { Artifact } from "./model";

type Diagram = Extract<Artifact, { kind: "diagram" }>;

// The seeded "Insert at the front" diagram (db/seed_local_artifacts.py), whose
// rows repeat each label as a first "Operation" column.
const seeded: Diagram = {
  kind: "diagram", id: "dg", title: "Insert at the front", topic: "Linked Lists",
  tracks: [
    { label: "Array", steps: [
      { cells: [{ label: "4", on: false }, { label: "7", on: false }, { label: "9", on: false }, { label: "", on: false }], caption: "The array holds 4, 7, 9." },
      { cells: [{ label: "4", on: false }, { label: "4", on: true }, { label: "7", on: true }, { label: "9", on: true }], caption: "Every element shifts one slot right." },
      { cells: [{ label: "2", on: true }, { label: "4", on: false }, { label: "7", on: false }, { label: "9", on: false }], caption: "Only now can 2 go into slot 0." },
    ] },
    { label: "Linked list", steps: [
      { cells: [{ label: "head", on: false }, { label: "4", on: false }, { label: "7", on: false }], caption: "head points at 4." },
      { cells: [{ label: "2", on: true }, { label: "4", on: false }, { label: "7", on: false }], caption: "Make a node for 2." },
      { cells: [{ label: "head", on: true }, { label: "2", on: false }, { label: "4", on: false }], caption: "Move head to the new node." },
    ] },
  ],
  columns: ["Operation", "Array", "Linked list"],
  rows: [
    { label: "Insert at front", cells: ["Insert at front", "O(n)", "O(1)"], emphasis: true },
    { label: "Access i-th", cells: ["Access i-th", "O(1)", "O(n)"] },
    { label: "Extra memory", cells: ["Extra memory", "None", "One pointer per node"] },
  ],
};

afterEach(cleanup);

describe("DiagramView", () => {
  it("steps every track together, forward, back, by number and over again", () => {
    render(<DiagramView a={seeded} />);
    const root = screen.getByTestId("artifact-diagram");
    expect(root.textContent).toContain("Step 1 of 3");
    expect(root.textContent).toContain("The array holds 4, 7, 9.");
    expect(root.textContent).toContain("head points at 4.");
    expect(screen.getByTestId("artifact-diagram-back").getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(screen.getByTestId("artifact-diagram-step"));
    expect(root.textContent).toContain("Step 2 of 3");
    expect(root.textContent).toContain("Every element shifts one slot right.");
    expect(root.textContent).toContain("Make a node for 2.");
    expect(screen.getByRole("status").textContent).toContain("Step 2 of 3");

    fireEvent.click(screen.getByTestId("artifact-diagram-goto-3"));
    expect(root.textContent).toContain("Move head to the new node.");
    expect(screen.getByTestId("artifact-diagram-step").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByTestId("artifact-diagram-step"));
    expect(root.textContent).toContain("Step 3 of 3");
    expect(screen.getByTestId("artifact-diagram-goto-3").getAttribute("aria-current")).toBe("step");

    fireEvent.click(screen.getByTestId("artifact-diagram-back"));
    expect(root.textContent).toContain("Step 2 of 3");
    fireEvent.click(screen.getByTestId("artifact-diagram-restart"));
    expect(root.textContent).toContain("Step 1 of 3");
  });

  it("reads each track's cells aloud, the changed ones and the empty slot named", () => {
    render(<DiagramView a={seeded} />);
    const [array, list] = screen.getAllByTestId("artifact-diagram-track");
    expect(within(array).getByRole("heading", { name: "Array" })).toBeTruthy();
    expect(array.textContent).toContain("Array: 4, 7, 9, empty.");
    expect(array.textContent).toContain("4071923"); // each value over its index: 4/0, 7/1, 9/2, empty/3
    fireEvent.click(screen.getByTestId("artifact-diagram-step"));
    expect(array.textContent).toContain("4 (changed), 7 (changed), 9 (changed)");
    expect(array.textContent).toContain("3 cells changed");
    expect(list.textContent).toContain("Linked list: 2 (changed), 4, 7.");
  });

  it("counts the cells each track has changed so far, by the track's own name, and crowns none", () => {
    render(<DiagramView a={seeded} />);
    const root = screen.getByTestId("artifact-diagram");
    expect(root.textContent).toContain("0cells changed in Array");
    fireEvent.click(screen.getByTestId("artifact-diagram-goto-3"));
    expect(root.textContent).toContain("4cells changed in Array");
    expect(root.textContent).toContain("2cells changed in Linked list");
    expect(root.querySelector(".bg-sap-50")).toBeNull(); // no "win" readout
    cleanup();
    render(<DiagramView a={{ ...seeded, tracks: [seeded.tracks[0], { label: "AND", steps: [{ cells: [{ label: "1", on: true }], caption: "c" }] }] }} />);
    expect(screen.getByTestId("artifact-diagram").textContent).toContain("1cell changed in AND");
    expect(cellsChanged(1)).toBe("1 cell changed");
    expect(cellsChanged(3)).toBe("3 cells changed");
  });

  it("numbers a track of bits from the right, so bit 3 is the box labelled 3", () => {
    const bits = (lit: number) => Array.from({ length: 8 }, (_, i) => ({ label: i === 0 ? "1" : "0", on: i === lit }));
    render(<DiagramView a={{ ...seeded, rows: [], columns: [], tracks: [{ label: "Sum bits b7..b0", steps: [{ cells: bits(4), caption: "Bit 3: 1 + carry 1 = 10." }] }] }} />);
    const indexes = screen.getAllByTestId("artifact-diagram-index").map((i) => i.textContent);
    expect(indexes).toEqual(["7", "6", "5", "4", "3", "2", "1", "0"]);
    // the lit box (the fifth from the left) is labelled 3
    expect(indexes[4]).toBe("3");
  });

  it("tells a track of bits by its name and its cells, or by what the writer says", () => {
    const cells = [{ label: "1", on: false }, { label: "0", on: false }];
    expect(numberedFromRight({ label: "Two's complement", steps: [] }, cells)).toBe(true);
    expect(numberedFromRight({ label: "8-bit binary", steps: [] }, cells)).toBe(true);
    expect(numberedFromRight({ label: "Array", steps: [] }, cells)).toBe(false);
    // a binary search over an array of numbers is not a track of bits
    expect(numberedFromRight({ label: "Binary search", steps: [] }, [{ label: "12", on: false }])).toBe(false);
    expect(numberedFromRight({ label: "Array", steps: [], indexFrom: "right" }, cells)).toBe(true);
    // "left" is the backend's default when the writer says nothing: it does not overrule bits
    expect(numberedFromRight({ label: "Bits", steps: [], indexFrom: "left" }, cells)).toBe(true);
    expect(numberedFromRight({ label: "Array", steps: [], indexFrom: "left" }, cells)).toBe(false);
  });

  it("names each place as the writer does when a cell carries its own index", () => {
    const cells = ["1", "0", "1"].map((label, i) => ({ label, on: false, index: `2^${2 - i}` }));
    render(<DiagramView a={{ ...seeded, rows: [], columns: [], tracks: [{ label: "Place values", steps: [{ cells, caption: "5" }] }] }} />);
    expect(screen.getAllByTestId("artifact-diagram-index").map((i) => i.textContent)).toEqual(["2^2", "2^1", "2^0"]);
  });

  it("titles the table with the diagram's own title, else a neutral one", () => {
    render(<DiagramView a={seeded} />);
    expect(screen.getByRole("region", { name: LESSON_COPY.compare })).toBeTruthy();
    expect(screen.getByTestId("artifact-diagram").textContent).not.toContain("What each one costs");
    cleanup();
    render(<DiagramView a={{ ...seeded, tableTitle: "Three ways to store -5" }} />);
    expect(screen.getByRole("region", { name: "Three ways to store -5" })).toBeTruthy();
  });

  it("heads the diagram with its kind and the concept, not the student's words as a title", () => {
    render(<DiagramView a={{ ...seeded, topic: "how do linked lists insert at the front, step by step" }} />);
    const group = screen.getByRole("group", { name: `Diagram: ${seeded.title}` });
    const tag = within(group).getByTestId("artifact-concept");
    expect(tag.getAttribute("title")).toBe("how do linked lists insert at the front, step by step");
    expect(tag.className).toContain("text-text-muted");
  });

  it("draws the costs once per row, the emphasised row marked and the cheaper cost ticked", () => {
    render(<DiagramView a={seeded} />);
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Operation", "Array", "Linked list"]);
    const insert = within(table).getByRole("row", { name: /Insert at front/ });
    expect(insert.textContent).toContain("Most tested");
    expect(insert.textContent?.match(/Insert at front/g)).toHaveLength(1);
    expect(within(insert).getAllByRole("cell")[1].textContent).toContain("(cheaper)");
    const memory = within(table).getByRole("row", { name: /Extra memory/ });
    expect(memory.textContent).not.toContain("(cheaper)");
  });

  it("has no step controls for a single step, and no table without rows", () => {
    render(<DiagramView a={{ ...seeded, tracks: [{ label: "Array", steps: [seeded.tracks[0].steps[0]] }], columns: [], rows: [] }} />);
    expect(screen.queryByTestId("artifact-diagram-step")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the comparison helpers", () => {
  it("drops a first column that repeats the row label, and keeps one that does not", () => {
    expect(tableOf(seeded.columns, seeded.rows).columns).toEqual(["Array", "Linked list"]);
    const plain = tableOf(["Array", "List"], [{ label: "Index", cells: ["O(1)", "O(n)"] }]);
    expect(plain).toEqual({ corner: "", columns: ["Array", "List"], rows: [{ label: "Index", cells: ["O(1)", "O(n)"] }] });
  });

  it("names the single cheapest Big-O cost, and none on a tie or a non-cost", () => {
    expect(cheapest(["O(n)", "O(1)"])).toBe(1);
    expect(cheapest(["O(n log n)", "O(n^2)", "O(log n)"])).toBe(2);
    expect(cheapest(["O(n)", "O(n)"])).toBe(-1);
    expect(cheapest(["None", "O(n)"])).toBe(-1);
  });
});
