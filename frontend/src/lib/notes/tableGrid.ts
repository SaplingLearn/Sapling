/**
 * What a table in the notes can have done to it: rows and columns added or
 * removed, cells cleared, widths and heights set, all as plain DOM changes.
 * `components/notes/useTableTools.ts` decides when; nothing here touches the
 * selection or the page around the table.
 *
 * Row 0 is the header. A table always keeps one row and one column; removing
 * everything is deleting the table, which is the caller's to do.
 */

/** A rectangle of cells, both ends included. */
export interface CellSpan { r0: number; c0: number; r1: number; c1: number }

const MIN_COL = 48;
const NEW_COL = 120;

export const colCount = (table: HTMLTableElement): number =>
  Math.max(0, ...[...table.rows].map(r => r.cells.length));

const hasHead = (table: HTMLTableElement) => table.rows[0]?.cells[0]?.tagName === "TH";

function makeCell(tag: string): HTMLElement {
  const cell = document.createElement(tag);
  cell.append(document.createElement("br"));
  return cell;
}

/** Add `n` rows so the first is row `at`. Nothing goes above the header. */
export function addRows(table: HTMLTableElement, at: number, n = 1): void {
  const cols = colCount(table);
  const before = table.rows[hasHead(table) ? Math.max(at, 1) : at];
  const body = table.tBodies[0] ?? table.createTBody();
  for (let i = 0; i < n; i++) {
    const tr = document.createElement("tr");
    for (let c = 0; c < cols; c++) tr.append(makeCell("td"));
    if (before) before.before(tr);
    else body.append(tr);
  }
}

/** Add `n` columns so the first is column `at`. */
export function addCols(table: HTMLTableElement, at: number, n = 1): void {
  for (let i = 0; i < n; i++) {
    for (const row of table.rows) {
      row.insertBefore(makeCell(row.cells[0]?.tagName ?? "td"), row.cells[at] ?? null);
    }
    const group = table.querySelector("colgroup");
    if (group) {
      const col = document.createElement("col");
      col.style.width = `${NEW_COL}px`;
      group.insertBefore(col, group.children[at] ?? null);
    }
  }
  fitToCols(table);
}

/** Remove rows `from`..`to`; the row left on top becomes the header. */
export function removeRows(table: HTMLTableElement, from: number, to: number): void {
  const head = hasHead(table);
  [...table.rows].slice(from, to + 1).forEach(r => r.remove());
  const top = table.rows[0];
  if (!head || !top || hasHead(table)) return;
  for (const td of [...top.cells]) {
    const th = document.createElement("th");
    th.append(...td.childNodes);
    td.replaceWith(th);
  }
  (table.tHead ?? table.createTHead()).append(top);
}

export function removeCols(table: HTMLTableElement, from: number, to: number): void {
  for (const row of table.rows) [...row.cells].slice(from, to + 1).forEach(c => c.remove());
  [...table.querySelectorAll("col")].slice(from, to + 1).forEach(c => c.remove());
  fitToCols(table);
}

export function cellsIn(table: HTMLTableElement, s: CellSpan): HTMLTableCellElement[][] {
  return [...table.rows].slice(s.r0, s.r1 + 1).map(r => [...r.cells].slice(s.c0, s.c1 + 1));
}

export function clearCells(table: HTMLTableElement, span: CellSpan): void {
  cellsIn(table, span).flat().forEach(c => c.replaceChildren(document.createElement("br")));
}

const isEmpty = (cell: Element) =>
  !cell.textContent?.trim() && !cell.querySelector("img, svg, .math, .imath");

/** How many rows at the bottom are empty and can go: what dragging the bar
 *  inwards may remove. Never the header, nor the last row under it. */
export function spareRows(table: HTMLTableElement): number {
  const rows = [...table.rows];
  const keep = hasHead(table) ? 2 : 1;
  let n = 0;
  while (rows.length - n > keep && [...rows[rows.length - 1 - n].cells].every(isEmpty)) n++;
  return n;
}

export function spareCols(table: HTMLTableElement): number {
  const cols = colCount(table);
  const empty = (c: number) => [...table.rows].every(r => !r.cells[c] || isEmpty(r.cells[c]));
  let n = 0;
  while (cols - n > 1 && empty(cols - 1 - n)) n++;
  return n;
}

/** Once columns have widths, the table is as wide as they add up to. */
function fitToCols(table: HTMLTableElement): void {
  const cols = [...table.querySelectorAll("col")];
  if (!cols.length) return;
  const sum = cols.reduce((w, c) => w + parseFloat(c.style.width || "0"), 0);
  table.style.width = `${Math.round(sum) + 2}px`; // its own border, both sides
}

/**
 * Set one column's width. A new table shares the page's width between its
 * columns; the first resize pins every column to `widths`, what it measures
 * now, so that only the dragged one moves.
 */
export function setColWidth(
  table: HTMLTableElement, index: number, width: number, widths: number[],
): void {
  let group = table.querySelector("colgroup");
  if (!group || group.children.length !== widths.length) {
    group?.remove();
    group = document.createElement("colgroup");
    for (const w of widths) {
      const col = document.createElement("col");
      col.style.width = `${Math.round(w)}px`;
      group.append(col);
    }
    table.prepend(group);
    table.style.tableLayout = "fixed";
  }
  (group.children[index] as HTMLElement).style.width = `${Math.round(Math.max(MIN_COL, width))}px`;
  fitToCols(table);
}

/** A row's height is a floor: its text still grows it. */
export function setRowHeight(table: HTMLTableElement, index: number, height: number): void {
  table.rows[index].style.height = `${Math.round(Math.max(0, height))}px`;
}

/** The caret goes to the end of a cell, ready to carry on typing. */
export function placeCaretInCell(cell: HTMLTableCellElement): void {
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(cell.textContent === "");
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
