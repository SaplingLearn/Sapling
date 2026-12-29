"use client";
/**
 * Tables in the notes, the way Notion does them. Nothing shows until the
 * pointer is on the table; then the last column and row offer a bar that adds
 * (or, dragged, adds and removes), every border can be dragged to resize, a
 * drag across cells or a click on a row's or column's grip highlights them,
 * and a right click offers what can be done to what is highlighted.
 *
 * All of it is drawn beside the editor by `TableTools`, never in it, so none
 * of it is saved with the notes. Positions are relative to the box around the
 * editor, which scrolls with the text.
 */
import React from "react";

import { notesHtml } from "@/lib/notes/codeEditors";
import {
  addCols, addRows, cellsIn, clearCells, colCount, placeCaretInCell, removeCols, removeRows,
  setColWidth, setRowHeight, spareCols, spareRows, type CellSpan,
} from "@/lib/notes/tableGrid";
import { useLatest } from "@/lib/notes/useLatest";

export type Axis = "col" | "row";

/** The note as it stands, to tell whether the page has changed since. */
const pageOf = (ed: HTMLElement | null) => (ed ? notesHtml(ed) : "");

/** Where a table and its borders are. `cols[i]` is the left of column i, and
 *  the last entry the table's right side; `rows` the same downwards. */
export interface TableLayout {
  cols: number[];
  rows: number[];
  /** What of the table shows: a wide one scrolls sideways in its block. */
  left: number;
  right: number;
}
export interface TableHover {
  table: HTMLTableElement;
  layout: TableLayout;
  r: number;
  c: number;
  /** The border under the pointer, by the row or column it ends. */
  edge: { axis: Axis; index: number } | null;
}
export interface TableSelection { table: HTMLTableElement; layout: TableLayout; span: CellSpan }

/** How far outside the table its bars and grips reach. */
export const REACH = 30;
const EDGE = 4;
/** A press that travels further than this is a drag. */
const DRAG_PX = 4;
/** Dragging the bar this far is one more column, however wide they are. */
const MAX_STEP = 96;

function measure(table: HTMLTableElement, box: HTMLElement): TableLayout {
  const o = box.getBoundingClientRect();
  const t = table.getBoundingClientRect();
  const view = (table.closest(".blk-body") ?? table).getBoundingClientRect();
  return {
    cols: [...(table.rows[0]?.cells ?? [])].map(c => c.getBoundingClientRect().left - o.left).concat(t.right - o.left),
    rows: [...table.rows].map(r => r.getBoundingClientRect().top - o.top).concat(t.bottom - o.top),
    left: Math.max(t.left, view.left) - o.left,
    right: Math.min(t.right, view.right) - o.left,
  };
}

/** The slot of `edges` that `at` falls in, or the nearest one to it. */
function slot(edges: number[], at: number): number {
  let i = 0;
  while (i < edges.length - 2 && at >= edges[i + 1]) i++;
  return i;
}
const sizes = (edges: number[]) => edges.slice(1).map((e, i) => e - edges[i]);

function onEdge(edges: number[], at: number): number | null {
  const i = edges.findIndex((e, n) => n > 0 && Math.abs(e - at) <= EDGE);
  return i < 0 ? null : i - 1;
}

/** Follow the pointer until the button comes up. */
function track(move: (e: MouseEvent) => void, done: (e: MouseEvent) => void) {
  const up = (e: MouseEvent) => {
    document.removeEventListener("mousemove", move);
    done(e);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up, { once: true });
}

export interface TableToolsInput {
  editorRef: React.RefObject<HTMLElement | null>;
  boxRef: React.RefObject<HTMLElement | null>;
  readOnly: boolean;
  onChange: () => void;
  /** Cells are highlighted; anything else floating should go. */
  onSelect: () => void;
}

interface Step { undo: () => void; redo: () => void; before: string; after: string }

export function useTableTools(input: TableToolsInput) {
  const { editorRef, boxRef, readOnly } = input;
  const changeRef = useLatest(input.onChange);
  const onSelectRef = useLatest(input.onSelect);
  const [hover, setHover] = React.useState<TableHover | null>(null);
  const [selection, setSelection] = React.useState<TableSelection | null>(null);
  const [menu, setMenu] = React.useState<{ x: number; y: number } | null>(null);
  /** Held through a drag, when the pointer may be anywhere. */
  const dragging = React.useRef(false);
  const past = React.useRef<Step[]>([]);
  const future = React.useRef<Step[]>([]);

  const remeasure = React.useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    // A row or column these name may have gone since.
    setHover(h => {
      if (!h?.table.isConnected) return null;
      const layout = measure(h.table, box);
      const [r, c] = [Math.min(h.r, layout.rows.length - 2), Math.min(h.c, layout.cols.length - 2)];
      const { edge } = h;
      const gone = edge && edge.index > (edge.axis === "col" ? layout.cols : layout.rows).length - 2;
      return { ...h, layout, r, c, edge: gone ? null : edge };
    });
    setSelection(s => {
      if (!s?.table.isConnected) return null;
      const layout = measure(s.table, box);
      const fits = s.span.r1 < layout.rows.length - 1 && s.span.c1 < layout.cols.length - 1;
      return fits ? { ...s, layout } : null;
    });
  }, [boxRef]);

  // Typing, a resize of the page or a block opening above all move a table
  // out from under what is drawn over it.
  React.useEffect(() => {
    const ed = editorRef.current;
    if (!ed || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(remeasure);
    seen.observe(ed);
    if (hover?.table) seen.observe(hover.table);
    if (selection?.table) seen.observe(selection.table);
    ed.addEventListener("scroll", remeasure, true);
    return () => { seen.disconnect(); ed.removeEventListener("scroll", remeasure, true); };
  }, [editorRef, remeasure, hover?.table, selection?.table]);

  // ── changing one ────────────────────────────────────────────────────────
  /** Browsers only undo what `execCommand` did, so these keep their own. */
  const record = React.useCallback((before: string, undo: () => void, redo: () => void) => {
    const after = pageOf(editorRef.current);
    if (after === before) return;
    past.current.push({ undo, redo, before, after });
    future.current = [];
    changeRef.current();
  }, [editorRef, changeRef]);

  /** Start a change to `table`; call what it returns once it is made. */
  const begin = React.useCallback((table: HTMLTableElement) => {
    // So that Ctrl+Z straight after reaches the editor.
    editorRef.current?.focus({ preventScroll: true });
    const page = pageOf(editorRef.current);
    const snap = () => ({ html: table.innerHTML, style: table.getAttribute("style") ?? "" });
    const put = (s: ReturnType<typeof snap>) => {
      table.innerHTML = s.html;
      if (s.style) table.setAttribute("style", s.style);
      else table.removeAttribute("style");
    };
    const was = snap();
    return () => {
      const is = snap();
      record(page, () => put(was), () => put(is));
      remeasure();
    };
  }, [editorRef, record, remeasure]);

  const deleteTable = React.useCallback((table: HTMLTableElement) => {
    const ed = editorRef.current;
    if (!ed) return;
    const page = pageOf(ed);
    const block = table.closest(".blk") ?? table;
    const { parentNode, nextSibling } = block;
    block.remove();
    setHover(null);
    setSelection(null);
    record(page, () => parentNode?.insertBefore(block, nextSibling), () => block.remove());
  }, [editorRef, record]);

  /** Undo or redo a table change, if that is what the page last had done. */
  const history = React.useCallback((back: boolean): boolean => {
    const [from, to] = back ? [past.current, future.current] : [future.current, past.current];
    const step = from.at(-1);
    if (!step || pageOf(editorRef.current) !== (back ? step.after : step.before)) return false;
    from.pop();
    to.push(step);
    if (back) step.undo();
    else step.redo();
    setSelection(null);
    remeasure();
    changeRef.current();
    return true;
  }, [editorRef, remeasure, changeRef]);

  // ── highlighting cells ──────────────────────────────────────────────────
  const select = React.useCallback((table: HTMLTableElement, span: CellSpan) => {
    const box = boxRef.current;
    if (!box) return;
    // The keys still have to reach the editor, but with no text selected.
    editorRef.current?.focus({ preventScroll: true });
    window.getSelection()?.removeAllRanges();
    onSelectRef.current();
    setSelection({ table, layout: measure(table, box), span });
  }, [editorRef, boxRef, onSelectRef]);

  const selectLine = React.useCallback((table: HTMLTableElement, axis: Axis, i: number) => {
    const [r1, c1] = [table.rows.length - 1, colCount(table) - 1];
    select(table, axis === "col" ? { r0: 0, c0: i, r1, c1: i } : { r0: i, c0: 0, r1: i, c1 });
  }, [select]);

  const tableAt = React.useCallback((node: EventTarget | null): HTMLTableElement | null => {
    const table = (node as Element | null)?.closest?.("table") as HTMLTableElement | null;
    const ok = table && editorRef.current?.contains(table)
      && !table.closest('[contenteditable="false"]');
    return ok ? table : null;
  }, [editorRef]);

  const onMouseDown = React.useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setSelection(null);
    const table = tableAt(e.target);
    const start = (e.target as Element).closest?.("td, th") as HTMLTableCellElement | null;
    const box = boxRef.current;
    if (readOnly || !table || !start || !box) return;
    const [r, c] = [(start.parentElement as HTMLTableRowElement).rowIndex, start.cellIndex];
    let crossed = false;
    dragging.current = true;
    track(ev => {
      const o = box.getBoundingClientRect();
      const layout = measure(table, box);
      const [r2, c2] = [slot(layout.rows, ev.clientY - o.top), slot(layout.cols, ev.clientX - o.left)];
      // Inside the first cell it is still text being selected.
      if (!crossed && r2 === r && c2 === c) return;
      crossed = true;
      ev.preventDefault();
      select(table, {
        r0: Math.min(r, r2), c0: Math.min(c, c2), r1: Math.max(r, r2), c1: Math.max(c, c2),
      });
    }, () => { dragging.current = false; });
  }, [boxRef, readOnly, tableAt, select]);

  const onMouseMove = React.useCallback((e: React.MouseEvent) => {
    const box = boxRef.current;
    if (readOnly || !box || dragging.current || e.buttons) return;
    const o = box.getBoundingClientRect();
    const [x, y] = [e.clientX - o.left, e.clientY - o.top];
    setHover(prev => {
      let table = tableAt(e.target);
      if (!table && prev?.table.isConnected) {
        const { rows, left, right } = prev.layout;
        const near = x > left - REACH && x < right + REACH
          && y > rows[0] - REACH && y < rows[rows.length - 1] + REACH;
        if (near) table = prev.table;
      }
      if (!table) return null;
      const layout = measure(table, box);
      const { cols, rows } = layout;
      const inX = x > layout.left && x < layout.right + EDGE;
      const inY = y > rows[0] && y < rows[rows.length - 1] + EDGE;
      const col = inY && inX ? onEdge(cols, x) : null;
      const row = inX && inY ? onEdge(rows, y) : null;
      const edge = col !== null ? { axis: "col" as const, index: col }
        : row !== null ? { axis: "row" as const, index: row } : null;
      return { table, layout, r: slot(rows, y), c: slot(cols, x), edge };
    });
  }, [boxRef, readOnly, tableAt]);

  const onMouseLeave = React.useCallback(() => { if (!dragging.current) setHover(null); }, []);

  // ── the bars and the borders ────────────────────────────────────────────
  /** Press on an add bar: a click adds one, a drag adds or removes. */
  const pullBar = React.useCallback((e: React.MouseEvent, axes: Axis[]) => {
    const at = hover;
    if (!at || e.button !== 0) return;
    e.preventDefault();
    const { table, layout } = at;
    const done = begin(table);
    const [x0, y0] = [e.clientX, e.clientY];
    const step = (edges: number[]) => Math.min(sizes(edges).at(-1) ?? MAX_STEP, MAX_STEP);
    const ways = axes.map(axis => {
      const col = axis === "col";
      const size = step(col ? layout.cols : layout.rows);
      const count = () => (col ? colCount(table) : table.rows.length);
      const from = count();
      const least = from - (col ? spareCols(table) : spareRows(table));
      return (d: number) => {
        const want = Math.max(least, from + Math.round(d / size));
        const have = count();
        if (want > have) (col ? addCols : addRows)(table, have, want - have);
        if (want < have) (col ? removeCols : removeRows)(table, want, have - 1);
      };
    });
    let moved = false;
    setSelection(null);
    dragging.current = true;
    track(ev => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_PX) return;
      moved = true;
      ways.forEach((go, i) => go(axes[i] === "col" ? ev.clientX - x0 : ev.clientY - y0));
      remeasure();
    }, () => {
      dragging.current = false;
      if (!moved) {
        if (axes.includes("col")) addCols(table, colCount(table));
        if (axes.includes("row")) addRows(table, table.rows.length);
      }
      done();
    });
  }, [hover, begin, remeasure]);

  const pullEdge = React.useCallback((e: React.MouseEvent) => {
    if (!hover?.edge || e.button !== 0) return;
    e.preventDefault();
    const { table, layout, edge } = hover;
    const done = begin(table);
    const col = edge.axis === "col";
    const from = sizes(col ? layout.cols : layout.rows);
    const start = col ? e.clientX : e.clientY;
    dragging.current = true;
    track(ev => {
      const to = from[edge.index] + (col ? ev.clientX : ev.clientY) - start;
      if (col) setColWidth(table, edge.index, to, from);
      else setRowHeight(table, edge.index, to);
      remeasure();
    }, () => { dragging.current = false; done(); });
  }, [hover, begin, remeasure]);

  // ── the right-click menu ────────────────────────────────────────────────
  const openMenu = React.useCallback((e: React.MouseEvent) => {
    const o = boxRef.current?.getBoundingClientRect();
    if (!o) return;
    e.preventDefault();
    setMenu({ x: e.clientX - o.left, y: e.clientY - o.top });
  }, [boxRef]);
  const closeMenu = React.useCallback(() => setMenu(null), []);

  const onContextMenu = React.useCallback((e: React.MouseEvent) => {
    const table = tableAt(e.target);
    const cell = (e.target as Element).closest?.("td, th") as HTMLTableCellElement | null;
    // Shift is the browser's own way past a page's menu.
    if (readOnly || !table || !cell || e.shiftKey) return;
    const [r, c] = [(cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex];
    const s = selection?.table === table ? selection.span : null;
    const inside = s && r >= s.r0 && r <= s.r1 && c >= s.c0 && c <= s.c1;
    select(table, inside ? s : { r0: r, c0: c, r1: r, c1: c });
    openMenu(e);
  }, [readOnly, tableAt, selection, select, openMenu]);

  /** Do something to what is highlighted, then let go of it. */
  const act = React.useCallback((what: TableAct) => {
    if (!selection) return;
    const { table, span: s } = selection;
    const all = (what === "delete-rows" && s.r0 === 0 && s.r1 === table.rows.length - 1)
      || (what === "delete-cols" && s.c0 === 0 && s.c1 === colCount(table) - 1);
    if (what === "delete-table" || all) { deleteTable(table); return; }
    const done = begin(table);
    if (what === "row-above") addRows(table, s.r0);
    if (what === "row-below") addRows(table, s.r1 + 1);
    if (what === "col-left") addCols(table, s.c0);
    if (what === "col-right") addCols(table, s.c1 + 1);
    if (what === "delete-rows") removeRows(table, s.r0, s.r1);
    if (what === "delete-cols") removeCols(table, s.c0, s.c1);
    if (what === "clear") clearCells(table, s);
    if (what !== "clear") setSelection(null);
    done();
  }, [selection, begin, deleteTable]);

  // ── the keyboard ────────────────────────────────────────────────────────
  /** Tab walks the cells, and off the end of the table it adds a row. */
  const walk = React.useCallback((back: boolean): boolean => {
    const node = window.getSelection()?.anchorNode;
    const at = node instanceof Element ? node : node?.parentElement;
    const table = tableAt(at ?? null);
    const cell = at?.closest("td, th");
    if (!table || !cell || at?.closest('.blk[data-blk="code"], .math, .imath')) return false;
    const cells = [...table.querySelectorAll<HTMLTableCellElement>("td, th")];
    const i = cells.indexOf(cell as HTMLTableCellElement) + (back ? -1 : 1);
    if (i === cells.length) {
      const done = begin(table);
      addRows(table, table.rows.length);
      done();
    }
    const next = i === cells.length ? table.rows[table.rows.length - 1].cells[0] : cells[i];
    if (next) placeCaretInCell(next);
    return true;
  }, [tableAt, begin]);

  /** True when the key was a table's, and so is dealt with. */
  const onKeyDown = React.useCallback((e: React.KeyboardEvent): boolean => {
    if (readOnly) return false;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const undo = mod && key === "z" && !e.shiftKey;
    const redo = mod && (key === "y" || (key === "z" && e.shiftKey));
    let mine = false;
    if (undo || redo) mine = history(undo);
    else if (key === "tab" && !mod) mine = walk(e.shiftKey);
    else if (selection && !mod && !["shift", "alt", "contextmenu", "f10"].includes(key)) {
      if (key === "backspace" || key === "delete") { act("clear"); mine = true; }
      else {
        const first = cellsIn(selection.table, selection.span)[0]?.[0];
        if (first) placeCaretInCell(first);
        setSelection(null);
        // A letter goes on to be typed there; Escape and the arrows stop.
        mine = key.length > 1;
      }
    }
    if (mine) e.preventDefault();
    return mine;
  }, [readOnly, history, walk, selection, act]);

  /** Highlighted cells copy as a table, or as tabbed text elsewhere. */
  const onCopy = React.useCallback((e: React.ClipboardEvent) => {
    if (!selection) return;
    const cells = cellsIn(selection.table, selection.span);
    e.preventDefault();
    e.clipboardData.setData("text/plain", cells.map(r => r.map(c => c.innerText.trim()).join("\t")).join("\n"));
    e.clipboardData.setData("text/html",
      `<table>${cells.map(r => `<tr>${r.map(c => `<td>${c.innerHTML}</td>`).join("")}</tr>`).join("")}</table>`);
    if (e.type === "cut" && !readOnly) act("clear");
  }, [selection, act, readOnly]);

  return {
    hover: readOnly ? null : hover, selection: readOnly ? null : selection, menu,
    onMouseDown, onMouseMove, onMouseLeave, onContextMenu, onKeyDown, onCopy,
    pullBar, pullEdge, selectLine, openMenu, closeMenu, act, history, record,
  };
}

export type TableAct = "row-above" | "row-below" | "col-left" | "col-right"
  | "delete-rows" | "delete-cols" | "delete-table" | "clear";
export type TableToolsState = ReturnType<typeof useTableTools>;
