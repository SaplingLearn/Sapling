"use client";
/**
 * What `useTableTools` draws over a table: the bars that add a row or column,
 * the grips that highlight one, the border being resized, the highlight, and
 * the right-click menu. It is the editor's sibling, so none of it is saved.
 */
import React from "react";

import { colCount } from "@/lib/notes/tableGrid";
import { cn } from "@/lib/cn";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";
import type { Axis, TableAct, TableHover, TableSelection, TableToolsState } from "./useTableTools";

const GAP = 6;
const BAR = 20;

export function TableTools({ tools, editorRef }: {
  tools: TableToolsState;
  editorRef: React.RefObject<HTMLElement | null>;
}) {
  const { hover, selection } = tools;
  return (
    <>
      {selection && <Highlighted selection={selection} />}
      {hover && <Bars hover={hover} tools={tools} />}
      {hover && !hover.edge && <Grips hover={hover} tools={tools} />}
      {hover?.edge && <Edge hover={hover} tools={tools} />}
      {selection && <TableMenu selection={selection} tools={tools} editorRef={editorRef} />}
    </>
  );
}

/** Kept to the part of a sideways-scrolled table that shows. */
function across(layout: TableHover["layout"], from: number, to: number) {
  const left = Math.max(from, layout.left);
  return { left, width: Math.max(0, Math.min(to, layout.right) - left) };
}

function Highlighted({ selection: { layout, span } }: { selection: TableSelection }) {
  const top = layout.rows[span.r0];
  return (
    <div
      data-testid="notes-table-selection"
      className="absolute z-8 pointer-events-none border-2 border-c-sky rounded-xs bg-c-sky/12"
      style={{ ...across(layout, layout.cols[span.c0], layout.cols[span.c1 + 1]), top, height: layout.rows[span.r1 + 1] - top }}
    />
  );
}

function Bars({ hover, tools }: { hover: TableHover; tools: TableToolsState }) {
  const { layout, r, c } = hover;
  const { rows, left, right } = layout;
  const [top, bottom] = [rows[0], rows[rows.length - 1]];
  const lastCol = c === layout.cols.length - 2;
  const lastRow = r === rows.length - 2;
  return (
    <>
      {lastCol && (
        <Bar axes={["col"]} tools={tools} style={{ left: right + GAP, top, width: BAR, height: bottom - top }} />
      )}
      {lastRow && (
        <Bar axes={["row"]} tools={tools} style={{ left, top: bottom + GAP, width: right - left, height: BAR }} />
      )}
      {lastCol && lastRow && (
        <Bar axes={["col", "row"]} tools={tools} style={{ left: right + GAP, top: bottom + GAP, width: BAR, height: BAR }} />
      )}
    </>
  );
}

function Bar({ axes, tools, style }: { axes: Axis[]; tools: TableToolsState; style: React.CSSProperties }) {
  const both = axes.length === 2;
  const one = both ? "row and column" : axes[0] === "col" ? "column" : "row";
  const many = both ? "rows and columns" : `${one}s`;
  return (
    <button
      type="button"
      tabIndex={-1}
      onMouseDown={e => tools.pullBar(e, axes)}
      aria-label={`Add a ${one}`}
      data-testid={`notes-table-add-${axes.join("-")}`}
      className={cn(
        "group absolute z-8 p-0 grid place-items-center rounded-sm border border-border bg-bg-soft text-text-muted hover:bg-bg-subtle hover:text-ink-800",
        both ? "cursor-nwse-resize" : axes[0] === "col" ? "cursor-ew-resize" : "cursor-ns-resize",
      )}
      style={style}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M6 2v8M2 6h8" />
      </svg>
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-full mt-2 hidden group-hover:block group-active:hidden pointer-events-none whitespace-nowrap py-1.5 px-2.5 rounded-sm bg-ink-800 text-sidenav-fg text-sm font-medium text-center shadow-md",
          axes[0] === "col" ? "right-0" : "left-1/2 -translate-x-1/2",
        )}
      >
        <b>Click</b> to add a new {one}<br /><b>Drag</b> to add or remove {many}
      </span>
    </button>
  );
}

/** A handle over the hovered column and beside the hovered row. */
function Grips({ hover, tools }: { hover: TableHover; tools: TableToolsState }) {
  const { table, layout, r, c } = hover;
  const { cols, rows, left } = layout;
  const col = across(layout, cols[c], cols[c + 1]);
  const grip = (axis: Axis, i: number, style: React.CSSProperties) => (
    <button
      type="button"
      tabIndex={-1}
      title={`Select this ${axis === "col" ? "column" : "row"}`}
      aria-label={`Select this ${axis === "col" ? "column" : "row"}`}
      data-testid={`notes-table-grip-${axis}`}
      onMouseDown={e => { e.preventDefault(); tools.selectLine(table, axis, i); }}
      onContextMenu={tools.openMenu}
      className={cn(
        "absolute z-9 p-0 grid place-items-center rounded-xs border border-border bg-bg-panel text-text-muted shadow-sm cursor-pointer hover:bg-bg-subtle hover:text-ink-800",
        axis === "col" ? "w-6 h-3.5" : "w-3.5 h-6",
      )}
      style={style}
    >
      <svg width={axis === "col" ? 12 : 6} height={axis === "col" ? 6 : 12} viewBox={axis === "col" ? "0 0 12 6" : "0 0 6 12"} fill="currentColor" aria-hidden="true">
        {[2, 6, 10].flatMap(a => [1.5, 4.5].map(b => (
          <circle key={`${a}-${b}`} cx={axis === "col" ? a : b} cy={axis === "col" ? b : a} r="1" />
        )))}
      </svg>
    </button>
  );
  return (
    <>
      {grip("col", c, { left: col.left + col.width / 2 - 12, top: rows[0] - 7 })}
      {grip("row", r, { left: left - 7, top: (rows[r] + rows[r + 1]) / 2 - 12 })}
    </>
  );
}

function Edge({ hover, tools }: { hover: TableHover; tools: TableToolsState }) {
  const { layout, edge } = hover;
  if (!edge) return null;
  const { cols, rows, left, right } = layout;
  const col = edge.axis === "col";
  const at = (col ? cols : rows)[edge.index + 1];
  return (
    <div
      onMouseDown={tools.pullEdge}
      data-testid={`notes-table-edge-${edge.axis}`}
      className={cn("absolute z-9 grid place-items-center", col ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize")}
      style={col
        ? { left: at - 4, top: rows[0], height: rows[rows.length - 1] - rows[0] }
        : { top: at - 4, left, width: right - left }}
    >
      <span className={cn("bg-c-sky rounded-full", col ? "w-0.75 h-full" : "h-0.75 w-full")} />
    </div>
  );
}

function TableMenu({ selection, tools, editorRef }: {
  selection: TableSelection; tools: TableToolsState; editorRef: React.RefObject<HTMLElement | null>;
}) {
  const { table, span: s } = selection;
  const wholeCols = s.r0 === 0 && s.r1 === table.rows.length - 1;
  const wholeRows = s.c0 === 0 && s.c1 === colCount(table) - 1;
  // A highlighted column is about columns, a row about rows; loose cells
  // (and the whole table) could mean either.
  const rows = !wholeCols || wholeRows;
  const cols = !wholeRows || wholeCols;
  const n = (from: number, to: number, what: string) =>
    (to > from ? `Delete ${to - from + 1} ${what}s` : `Delete ${what}`);
  const item = (what: TableAct, label: string, disabled = false) => (
    <MenuItem
      key={what}
      disabled={disabled}
      onSelect={() => tools.act(what)}
      data-testid={`notes-table-${what}`}
      className={cn("min-h-9", what.startsWith("delete") && "text-err")}
    >{label}</MenuItem>
  );
  return (
    <Menu open={!!tools.menu} onOpenChange={open => { if (!open) tools.closeMenu(); }}>
      <MenuTrigger asChild>
        <span className="absolute size-px pointer-events-none" style={{ left: tools.menu?.x ?? 0, top: tools.menu?.y ?? 0 }} />
      </MenuTrigger>
      <MenuContent
        label="Table"
        sideOffset={2}
        onCloseAutoFocus={e => { e.preventDefault(); editorRef.current?.focus({ preventScroll: true }); }}
      >
        {rows && item("row-above", "Insert row above", s.r0 === 0)}
        {rows && item("row-below", "Insert row below")}
        {cols && item("col-left", "Insert column left")}
        {cols && item("col-right", "Insert column right")}
        <MenuSeparator />
        {item("clear", "Clear contents")}
        {rows && item("delete-rows", n(s.r0, s.r1, "row"))}
        {cols && item("delete-cols", n(s.c0, s.c1, "column"))}
        {item("delete-table", "Delete table")}
      </MenuContent>
    </Menu>
  );
}
