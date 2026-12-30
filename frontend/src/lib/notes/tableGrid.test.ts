// @vitest-environment jsdom
/** What each table change leaves behind, read back as a grid of text. */
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import {
  addCols, addRows, clearCells, removeCols, removeRows, setColWidth, setRowHeight, spareCols, spareRows,
} from "./tableGrid";

function make(head = ["A", "B"], rows = [["1", "2"], ["3", "4"]]): HTMLTableElement {
  const div = document.createElement("div");
  div.innerHTML = BLOCKS.table(head, rows);
  return div.querySelector("table")!;
}
const grid = (t: HTMLTableElement) =>
  [...t.rows].map(r => [...r.cells].map(c => c.textContent).join("|"));
const widths = (t: HTMLTableElement) =>
  [...t.querySelectorAll("col")].map(c => c.style.width);

describe("adding", () => {
  it("puts rows where asked, but never above the header", () => {
    const t = make();
    addRows(t, 2);
    expect(grid(t)).toEqual(["A|B", "1|2", "|", "3|4"]);
    addRows(t, 0);
    expect(grid(t)[0]).toBe("A|B");
    addRows(t, 5, 2);
    expect(t.rows).toHaveLength(7);
    expect(t.tHead!.rows).toHaveLength(1);
  });

  it("adds a row under a header that has none", () => {
    const t = make(["A"], []);
    addRows(t, 1);
    expect(t.tBodies[0].rows).toHaveLength(1);
  });

  it("puts columns where asked, headed like the others", () => {
    const t = make();
    addCols(t, 1);
    expect(grid(t)).toEqual(["A||B", "1||2", "3||4"]);
    expect(t.rows[0].cells[1].tagName).toBe("TH");
  });
});

describe("removing", () => {
  it("removes a run of rows or columns", () => {
    const t = make(["A", "B", "C"], [["1", "2", "3"], ["4", "5", "6"]]);
    removeCols(t, 0, 1);
    expect(grid(t)).toEqual(["C", "3", "6"]);
    removeRows(t, 1, 1);
    expect(grid(t)).toEqual(["C", "6"]);
  });

  it("makes the next row the header when the header goes", () => {
    const t = make();
    removeRows(t, 0, 0);
    expect(grid(t)).toEqual(["1|2", "3|4"]);
    expect([...t.tHead!.rows[0].cells].map(c => c.tagName)).toEqual(["TH", "TH"]);
  });

  it("clears cells without removing them", () => {
    const t = make();
    clearCells(t, { r0: 1, c0: 0, r1: 2, c1: 0 });
    expect(grid(t)).toEqual(["A|B", "|2", "|4"]);
  });
});

describe("what a drag inwards may take", () => {
  it("counts only the empty rows and columns at the end", () => {
    const t = make();
    expect([spareRows(t), spareCols(t)]).toEqual([0, 0]);
    addRows(t, 3, 2);
    addCols(t, 2, 1);
    expect([spareRows(t), spareCols(t)]).toEqual([2, 1]);
  });

  it("always leaves a row under the header and one column", () => {
    const t = make(["", ""], [["", ""], ["", ""]]);
    expect([spareRows(t), spareCols(t)]).toEqual([1, 1]);
  });
});

describe("sizes", () => {
  it("moves only the dragged column, and the table with it", () => {
    const t = make();
    setColWidth(t, 0, 260, [200, 300]);
    expect(widths(t)).toEqual(["260px", "300px"]);
    expect(t.style.width).toBe("562px");
    setColWidth(t, 1, 5, [260, 300]);
    expect(widths(t)).toEqual(["260px", "48px"]);
  });

  it("keeps the widths in step with columns added and removed", () => {
    const t = make();
    setColWidth(t, 0, 200, [200, 300]);
    addCols(t, 1);
    expect(widths(t)).toEqual(["200px", "120px", "300px"]);
    removeCols(t, 0, 0);
    expect(widths(t)).toEqual(["120px", "300px"]);
    expect(t.style.width).toBe("422px");
  });

  it("gives a row a height", () => {
    const t = make();
    setRowHeight(t, 1, 80.4);
    expect(t.rows[1].style.height).toBe("80px");
  });
});
