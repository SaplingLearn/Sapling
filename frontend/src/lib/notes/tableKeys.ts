/**
 * The pure DOM mutations behind a table's directional row/column controls.
 *
 * A table used to need an Edit/Done gate because the editor around it is one
 * `contentEditable`: without `contenteditable="false"` on the table itself, a
 * cell took typing whether or not Edit had ever been pressed. Every product
 * studied disagrees with that gate (notes-block-spec.md §5) and the owner
 * dropped it (2026-12-22, reversing the 2026-12-20 report that asked for it):
 * a table is editable the instant you click a cell, same as the rest of the
 * document.
 *
 * What replaces the gate's `+ Row` / `+ Column` (always appended at the end)
 * is a set of controls relative to the cell the caret is actually in: insert
 * a row above or below it, a column to its left or right, or delete that row
 * or column. `useNoteBlocks.ts` resolves which cell that is (a SAVED
 * reference, read on `selectionchange`, the same pattern `useNoteEditor.ts`'s
 * `lastRange` uses — clicking a button moves or collapses the live selection
 * before an action handler ever runs) and passes it in here; everything in
 * this file is a plain DOM mutation, so it is unit-tested directly in jsdom
 * rather than through `document.execCommand`, which jsdom has none of.
 */

/** The `<table>` a cell belongs to, or null if it is not inside one. */
export function tableOf(cell: HTMLTableCellElement): HTMLTableElement | null {
  return cell.closest("table");
}

/** A fresh body row with `cols` empty cells, matching `BLOCKS.table()`'s own shape. */
function makeRow(cols: number): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.innerHTML = "<td><br></td>".repeat(cols);
  return tr;
}

/** Whether the table has more than its one required body row. */
export function canDeleteRow(table: HTMLTableElement): boolean {
  return table.querySelectorAll("tbody tr").length > 1;
}

/** Whether the table has more than its one required column. */
export function canDeleteCol(table: HTMLTableElement): boolean {
  return table.querySelectorAll("thead th").length > 1;
}

/**
 * Insert a body row above `cell`'s own row. The header has nothing above it
 * to insert before, so a cell in `<thead>` refuses (null) rather than
 * inventing a second header row.
 */
export function insertRowAbove(cell: HTMLTableCellElement): HTMLTableRowElement | null {
  if (cell.tagName === "TH") return null;
  const table = tableOf(cell);
  const tbody = table?.querySelector("tbody");
  if (!table || !tbody) return null;
  const row = makeRow(table.querySelectorAll("thead th").length);
  cell.closest("tr")!.before(row);
  return row;
}

/**
 * Insert a body row below `cell`'s own row. A cell in `<thead>` inserts at
 * the very top of the body, i.e. still below the header, which is the only
 * reading of "below" a header cell has.
 */
export function insertRowBelow(cell: HTMLTableCellElement): HTMLTableRowElement | null {
  const table = tableOf(cell);
  const tbody = table?.querySelector("tbody");
  if (!table || !tbody) return null;
  const row = makeRow(table.querySelectorAll("thead th").length);
  if (cell.tagName === "TH") tbody.prepend(row);
  else cell.closest("tr")!.after(row);
  return row;
}

/**
 * Delete `cell`'s own row. Refuses the header, and refuses the last body row.
 * Returns the cell now sitting where `cell` was (the row that took its
 * place, same column), so the caller has somewhere to put the caret back.
 */
export function deleteRow(cell: HTMLTableCellElement): HTMLTableCellElement | null {
  if (cell.tagName === "TH") return null;
  const table = tableOf(cell);
  if (!table || !canDeleteRow(table)) return null;
  const idx = cell.cellIndex;
  const tr = cell.closest("tr")!;
  const next = (tr.nextElementSibling ?? tr.previousElementSibling) as HTMLTableRowElement;
  tr.remove();
  return (next.children[idx] as HTMLTableCellElement | undefined) ?? null;
}

/** Insert a `<th>`/`<td>` at `idx` in every row (the header included). */
function insertColumnAt(table: HTMLTableElement, idx: number): void {
  const headerRow = table.querySelector("thead tr");
  if (headerRow) {
    const th = document.createElement("th");
    th.textContent = "New column";
    headerRow.insertBefore(th, headerRow.children[idx] ?? null);
  }
  table.querySelectorAll("tbody tr").forEach(tr => {
    const td = document.createElement("td");
    td.innerHTML = "<br>";
    tr.insertBefore(td, tr.children[idx] ?? null);
  });
}

/** Insert a column to the left of `cell`'s own column, returning the new cell in `cell`'s own row. */
export function insertColLeft(cell: HTMLTableCellElement): HTMLTableCellElement | null {
  const table = tableOf(cell);
  if (!table) return null;
  const idx = cell.cellIndex;
  insertColumnAt(table, idx);
  return cell.closest("tr")!.children[idx] as HTMLTableCellElement;
}

/** Insert a column to the right of `cell`'s own column, returning the new cell in `cell`'s own row. */
export function insertColRight(cell: HTMLTableCellElement): HTMLTableCellElement | null {
  const table = tableOf(cell);
  if (!table) return null;
  const idx = cell.cellIndex + 1;
  insertColumnAt(table, idx);
  return cell.closest("tr")!.children[idx] as HTMLTableCellElement;
}

/**
 * Delete `cell`'s own column (the header's cell at that index included).
 * Refuses the last column. Returns the cell now sitting where `cell` was,
 * in the same row, so the caller has somewhere to put the caret back.
 */
export function deleteCol(cell: HTMLTableCellElement): HTMLTableCellElement | null {
  const table = tableOf(cell);
  if (!table || !canDeleteCol(table)) return null;
  const idx = cell.cellIndex;
  const row = cell.closest("tr")!;
  table.querySelectorAll("tr").forEach(tr => tr.children[idx]?.remove());
  const nextIdx = Math.max(0, idx - 1);
  return (row.children[nextIdx] as HTMLTableCellElement | undefined) ?? null;
}

/** Put the caret at the start of a cell's own content, so an insert or a delete leaves it somewhere to type. */
export function placeCaretInCell(cell: HTMLTableCellElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Disable (not merely no-op) the delete-row / delete-column buttons once
 * their guard applies: a table with a head and no body, or no columns, is
 * not a table. `disabled` is what makes a refused control read as refused to
 * assistive technology, not only by colour (WCAG 2.1 AA) — run this after
 * every row/column change, including the first render of a table already in
 * the document when it loads.
 */
export function syncTableBarState(blk: HTMLElement): void {
  const table = blk.querySelector("table");
  const bar = blk.querySelector(".tbl-bar");
  if (!table || !bar) return;
  const delRow = bar.querySelector<HTMLButtonElement>('[data-act="delrow"]');
  const delCol = bar.querySelector<HTMLButtonElement>('[data-act="delcol"]');
  if (delRow) delRow.disabled = !canDeleteRow(table);
  if (delCol) delCol.disabled = !canDeleteCol(table);
}
