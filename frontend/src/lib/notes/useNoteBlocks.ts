"use client";
/**
 * What a click inside the editor does to a block: tick a checklist item, show
 * an answer, switch a matrix between 2×2 and 3×3, add or remove a table row
 * or column, and remove a block.
 *
 * The editor is a `contentEditable`, so every block is markup carrying
 * `data-act` attributes, and this is the one delegated handler that reads
 * them — which is why a block that comes back from a save behaves without
 * being re-wired.
 *
 * Ported from `onEdClick` / `onEdInput` in `designs/Sapling Notes.dc.html`.
 */
import React from "react";

import { BLOCKS, handleCodeShortcutInput, matrixOutput } from "./blocks";
import { handleChecklistInput, handleChecklistKeyDown } from "./checklistKeys";
import { highlightCode, normaliseLang } from "./codeHighlight";
import {
  deleteCol, deleteRow, insertColLeft, insertColRight, insertRowAbove, insertRowBelow,
  placeCaretInCell, syncTableBarState,
} from "./tableKeys";
import { useLatest } from "./useLatest";

export interface NoteBlocks {
  /** Delegated click handler for the editor. */
  onClick: (e: React.MouseEvent) => void;
  /** Delegated input handler, for the inputs blocks contain. */
  onInput: (e: React.FormEvent) => void;
  /** Delegated keydown handler: Enter/Backspace/Tab inside a checklist. */
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export interface NoteBlocksInput {
  /** The editor's own contentEditable root, so the table-caret tracker below
   *  can tell a selection inside it from one anywhere else on the page. */
  editorRef: React.RefObject<HTMLElement | null>;
  onChange: () => void;
  /** Re-renders graphs and equations after a block is replaced. */
  refresh: () => void;
}

/**
 * One block action. `cell` is the SAVED table cell the caret was last known
 * to be in (see the `selectionchange` listener in `useNoteBlocks` below) —
 * only the directional table actions read it; every other action ignores the
 * extra argument.
 */
type Action = (
  btn: HTMLElement, blk: HTMLElement | null, cell: HTMLTableCellElement | null,
) => boolean | void;

const remove: Action = (_btn, blk) => {
  if (!blk) return false;
  // Every block's "×" removes it, the table's included. It used to leave
  // edit mode instead, which left the table with no way out at all: the only
  // "Delete table" button lives in the bar that edit mode shows, so a table
  // read back from a save could not be deleted (owner, 2026-12-22). "Done"
  // is what leaves edit mode.
  // The empty paragraph the block was inserted with goes too, so removing a
  // block does not leave a gap behind.
  const next = blk.nextSibling as HTMLElement | null;
  if (next && next.tagName === "P" && !next.textContent?.trim()) next.remove();
  blk.remove();
  return true;
};

const toggleCheck: Action = btn => {
  const li = btn.closest("li");
  if (!li) return false;
  li.setAttribute("data-done", li.getAttribute("data-done") === "1" ? "0" : "1");
};

const toggleOpen: Action = (btn, blk) => {
  if (!blk) return false;
  const open = blk.getAttribute("data-open") === "1" ? "0" : "1";
  blk.setAttribute("data-open", open);
  if (blk.dataset.blk === "qa") btn.textContent = open === "1" ? "Hide Answer" : "Show Answer";
};

const resizeMatrix = (n: 2 | 3): Action => (_btn, blk) => {
  if (!blk) return false;
  const tmp = document.createElement("div");
  tmp.innerHTML = BLOCKS.matrix(n);
  const replacement = tmp.firstChild;
  if (!replacement) return false;
  blk.replaceWith(replacement);
};

/**
 * The six directional table actions all need the SAVED caret cell, not the
 * live selection: pressing a `contenteditable="false"` button can steal or
 * collapse the selection before this ever runs, exactly the hazard
 * `useNoteEditor.ts`'s `lastRange` exists for elsewhere in this editor. Each
 * one refuses (returns false, no save, no re-render) when there is no saved
 * cell, the cell has left the DOM, or the move/delete is itself refused (the
 * last body row, the last column) — `syncTableBarState` is what makes a
 * refused control look disabled rather than silently doing nothing, and runs
 * again after every successful one since the guard can newly apply.
 */
function tableDirectionalAction(
  run: (cell: HTMLTableCellElement) => HTMLTableCellElement | null,
): Action {
  return (_btn, blk, cell) => {
    if (!blk || !cell || !blk.contains(cell)) return false;
    const next = run(cell);
    if (!next) return false;
    placeCaretInCell(next);
    syncTableBarState(blk);
  };
}

const insertRowAboveAction = tableDirectionalAction(cell => {
  const row = insertRowAbove(cell);
  return row ? (row.children[cell.cellIndex] as HTMLTableCellElement) : null;
});

const insertRowBelowAction = tableDirectionalAction(cell => {
  const row = insertRowBelow(cell);
  return row ? (row.children[cell.cellIndex] as HTMLTableCellElement) : null;
});

const insertColLeftAction = tableDirectionalAction(insertColLeft);
const insertColRightAction = tableDirectionalAction(insertColRight);
const deleteRowAction = tableDirectionalAction(deleteRow);
const deleteColAction = tableDirectionalAction(deleteCol);

/**
 * Copy a code block's source to the clipboard, and say so on the button for
 * a beat. The label is restored from `textContent` rather than a stored flag
 * so a block saved mid-copy still reads "Copy" when it comes back.
 */
function copyCode(btn: HTMLElement, blk: HTMLElement | null): boolean {
  const code = blk?.querySelector(".code-ed code")?.textContent ?? "";
  void navigator.clipboard?.writeText(code).then(() => {
    btn.textContent = "Copied";
    setTimeout(() => { btn.textContent = "Copy"; }, 1200);
  }).catch(() => { btn.textContent = "Copy failed"; });
  // Nothing in the document changed, so no save and no re-render.
  return false;
}

const ACTIONS: Record<string, Action> = {
  del: remove,
  "code-copy": copyCode,
  check: toggleCheck,
  open: toggleOpen,
  mx2: resizeMatrix(2),
  mx3: resizeMatrix(3),
  rowabove: insertRowAboveAction,
  rowbelow: insertRowBelowAction,
  colleft: insertColLeftAction,
  colright: insertColRightAction,
  delrow: deleteRowAction,
  delcol: deleteColAction,
};

export function useNoteBlocks({ editorRef, onChange, refresh }: NoteBlocksInput): NoteBlocks {
  const changeRef = useLatest(onChange);
  const refreshRef = useLatest(refresh);

  /**
   * The table cell the caret was last known to be in, read on every
   * `selectionchange` rather than at click time: a click on a
   * `contenteditable="false"` button in `.tbl-bar` can steal or collapse the
   * live selection before the handler below ever runs (the same hazard
   * `useNoteEditor.ts`'s `lastRange` exists for). Also drives which table's
   * bar is revealed (`data-active`), since a contentEditable has no
   * per-element browser focus for `:focus-within` to key off.
   */
  const lastCellRef = React.useRef<HTMLTableCellElement | null>(null);

  React.useEffect(() => {
    const onSelectionChange = () => {
      const ed = editorRef.current;
      if (!ed) return;
      const anchor = window.getSelection()?.anchorNode ?? null;
      const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
      ed.querySelectorAll('.blk[data-blk="table"][data-active="1"]')
        .forEach(b => b.removeAttribute("data-active"));
      if (!anchorEl || !ed.contains(anchorEl)) return;
      const cell = anchorEl.closest("td, th") as HTMLTableCellElement | null;
      const blk = cell?.closest('.blk[data-blk="table"]') as HTMLElement | null;
      if (!cell || !blk) return;
      lastCellRef.current = cell;
      blk.setAttribute("data-active", "1");
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [editorRef]);

  const onClick = React.useCallback((e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest?.("[data-act]") as HTMLElement | null;
    if (!btn) return;
    const act = btn.getAttribute("data-act") || "";
    // The graph block has its own handler; its actions all start `g-`.
    if (act.startsWith("g-")) return;
    const run = ACTIONS[act];
    if (!run) return;

    e.preventDefault();
    const blk = btn.closest(".blk") as HTMLElement | null;
    if (run(btn, blk, lastCellRef.current) === false) return;
    refreshRef.current();
    changeRef.current();
  }, [changeRef, refreshRef]);

  /**
   * Enter/Backspace/Tab inside a checklist: `checklistKeys.ts` decides what
   * changed (exit, nest, un-nest), this only applies the usual
   * preventDefault-then-react-to-it shape every other delegated handler
   * here uses.
   */
  const onKeyDown = React.useCallback((e: React.KeyboardEvent) => {
    if (!handleChecklistKeyDown(e.key, e.shiftKey)) return;
    e.preventDefault();
    refreshRef.current();
    changeRef.current();
  }, [changeRef, refreshRef]);

  const onInput = React.useCallback((e: React.FormEvent) => {
    const el = e.target as HTMLElement;

    // A native Enter inside `ul.check` already split the `<li>`; a `[]`/
    // `[ ]`+space just typed may have started a new one. Neither needs
    // `preventDefault` (nothing here fights the browser), so it runs
    // before the rest of this handler rather than instead of it.
    handleChecklistInput();

    // Same story for ```` ``` ````+space: turn it into a code block the way
    // `handleChecklistInput` turns `[]`+space into a checklist. Runs after,
    // not instead, for the same reason (nothing here fights the browser).
    handleCodeShortcutInput();

    // The code block's language dropdown. A `<select>` fires `input` as well
    // as `change`, so it arrives here with the rest of a block's fields.
    if (el?.tagName === "SELECT" && el.classList.contains("code-lang")) {
      const sel = el as HTMLSelectElement;
      const lang = normaliseLang(sel.value);
      const blk = sel.closest(".blk") as HTMLElement | null;
      if (blk) {
        blk.dataset.lang = lang;
        // The `selected` ATTRIBUTE, like the matrix's `value` above: only the
        // attribute survives `innerHTML` being saved and read back.
        for (const opt of sel.options) {
          if (opt.value === lang) opt.setAttribute("selected", "");
          else opt.removeAttribute("selected");
        }
        const pre = blk.querySelector(".code-ed") as HTMLElement | null;
        if (pre) highlightCode(pre);
      }
      changeRef.current();
      return;
    }

    // Typing in a code block recolours it. `highlightCode` restores the
    // caret, so this can run on every keystroke.
    const pre = el?.closest?.(".code-ed") as HTMLElement | null;
    if (pre) {
      highlightCode(pre);
      changeRef.current();
      return;
    }

    if (el?.tagName === "INPUT") {
      const field = el as HTMLInputElement;
      // The VALUE ATTRIBUTE, not the property: only the attribute survives
      // `innerHTML` being saved and read back.
      field.setAttribute("value", field.value);

      const blk = field.closest(".blk") as HTMLElement | null;
      if (blk?.dataset.blk === "matrix") {
        const o = matrixOutput(
          [...blk.querySelectorAll<HTMLInputElement>(".mx-grid input")].map(i => i.value),
        );
        const out = blk.querySelector(".mx-out");
        const note = blk.querySelector(".mx-note");
        if (out) out.innerHTML = o.out;
        if (note) note.textContent = o.note;
      }
    }
    changeRef.current();
  }, [changeRef]);

  return { onClick, onInput, onKeyDown };
}
