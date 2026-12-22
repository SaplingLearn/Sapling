// @vitest-environment jsdom
/**
 * The pure DOM mutations behind a table's directional row/column controls.
 * None of these touch `document.execCommand` (jsdom has none, CLAUDE.md) —
 * this is the index arithmetic itself: which row or column a cell maps to,
 * and what the table looks like after each insert and delete.
 */
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import {
  canDeleteCol, canDeleteRow, deleteCol, deleteRow, insertColLeft, insertColRight,
  insertRowAbove, insertRowBelow, syncTableBarState,
} from "./tableKeys";

function tableFrom(html: string): HTMLTableElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.querySelector("table")!;
}

/** The cell at the given body row/column, or the header cell when `row` is -1. */
function cellAt(table: HTMLTableElement, row: number, col: number): HTMLTableCellElement {
  const tr = row === -1
    ? table.querySelector("thead tr")!
    : table.querySelectorAll("tbody tr")[row];
  return tr.children[col] as HTMLTableCellElement;
}

/** The table's text, row by row, so a structural change is easy to read in one assertion. */
function grid(table: HTMLTableElement): string[][] {
  return [...table.querySelectorAll("tr")].map(
    tr => [...tr.children].map(c => c.textContent ?? ""),
  );
}

describe("insertRowAbove / insertRowBelow", () => {
  it("inserts a body row directly above the cell's own row", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"], ["3", "4"]]));
    const row = insertRowAbove(cellAt(table, 1, 0));
    expect(row).toBeTruthy();
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"], ["", ""], ["3", "4"]]);
    // The new row has exactly as many cells as the header.
    expect(row!.children).toHaveLength(2);
  });

  it("inserts a body row directly below the cell's own row", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"], ["3", "4"]]));
    insertRowBelow(cellAt(table, 0, 0));
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"], ["", ""], ["3", "4"]]);
  });

  it("refuses to insert a row above the header: nothing is above it", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"]]));
    expect(insertRowAbove(cellAt(table, -1, 0))).toBeNull();
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"]]);
  });

  it("reads \"below the header\" as the top of the body", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"]]));
    insertRowBelow(cellAt(table, -1, 0));
    expect(grid(table)).toEqual([["A", "B"], ["", ""], ["1", "2"]]);
  });
});

describe("deleteRow", () => {
  it("removes exactly the cell's own row", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"], ["3", "4"], ["5", "6"]]));
    const next = deleteRow(cellAt(table, 1, 1));
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"], ["5", "6"]]);
    // The caller is handed somewhere to put the caret back: the row that
    // took the deleted row's place, same column.
    expect(next?.textContent).toBe("6");
  });

  it("refuses the last body row: a table with a head and no body is not a table", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"]]));
    expect(deleteRow(cellAt(table, 0, 0))).toBeNull();
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"]]);
  });

  it("refuses a header cell: the header is never a row to delete", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"], ["3", "4"]]));
    expect(deleteRow(cellAt(table, -1, 0))).toBeNull();
    expect(grid(table)).toEqual([["A", "B"], ["1", "2"], ["3", "4"]]);
  });
});

describe("insertColLeft / insertColRight", () => {
  it("inserts a column at the cell's own index, in the header and every body row", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"]]));
    insertColLeft(cellAt(table, 0, 1));
    expect(grid(table)).toEqual([["A", "New column", "B"], ["1", "", "2"]]);
  });

  it("inserts to the right of the cell's own column", () => {
    const table = tableFrom(BLOCKS.table(["A", "B"], [["1", "2"]]));
    insertColRight(cellAt(table, 0, 0));
    expect(grid(table)).toEqual([["A", "New column", "B"], ["1", "", "2"]]);
  });

  it("a column inserted left of the first column becomes the new first column", () => {
    const table = tableFrom(BLOCKS.table(["A"], [["1"]]));
    insertColLeft(cellAt(table, 0, 0));
    expect(grid(table)).toEqual([["New column", "A"], ["", "1"]]);
  });
});

describe("deleteCol", () => {
  it("removes exactly the cell's own column, header cell included", () => {
    const table = tableFrom(BLOCKS.table(["A", "B", "C"], [["1", "2", "3"]]));
    const next = deleteCol(cellAt(table, 0, 1));
    expect(grid(table)).toEqual([["A", "C"], ["1", "3"]]);
    expect(next?.textContent).toBe("1");
  });

  it("refuses the last column", () => {
    const table = tableFrom(BLOCKS.table(["A"], [["1"]]));
    expect(deleteCol(cellAt(table, 0, 0))).toBeNull();
    expect(grid(table)).toEqual([["A"], ["1"]]);
  });
});

describe("canDeleteRow / canDeleteCol and the bar's disabled state", () => {
  it("disables delete-row and delete-column once only one of each is left", () => {
    const html = BLOCKS.table(["A"], [["1"]]);
    const div = document.createElement("div");
    div.innerHTML = html;
    const blk = div.querySelector('.blk[data-blk="table"]')!;
    const table = blk.querySelector("table")!;
    expect(canDeleteRow(table)).toBe(false);
    expect(canDeleteCol(table)).toBe(false);

    syncTableBarState(blk as HTMLElement);
    const delRow = blk.querySelector<HTMLButtonElement>('[data-act="delrow"]')!;
    const delCol = blk.querySelector<HTMLButtonElement>('[data-act="delcol"]')!;
    expect(delRow.disabled).toBe(true);
    expect(delCol.disabled).toBe(true);
  });

  it("re-enables once there is more than one row or column again", () => {
    const html = BLOCKS.table(["A", "B"], [["1", "2"], ["3", "4"]]);
    const div = document.createElement("div");
    div.innerHTML = html;
    const blk = div.querySelector('.blk[data-blk="table"]')!;
    const table = blk.querySelector("table")!;
    syncTableBarState(blk as HTMLElement);
    const delRow = blk.querySelector<HTMLButtonElement>('[data-act="delrow"]')!;
    const delCol = blk.querySelector<HTMLButtonElement>('[data-act="delcol"]')!;
    expect(delRow.disabled).toBe(false);
    expect(delCol.disabled).toBe(false);

    deleteRow(cellAt(table, 1, 0));
    syncTableBarState(blk as HTMLElement);
    expect(delRow.disabled).toBe(true);
  });
});
