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
  onChange: () => void;
  /** Re-renders graphs and equations after a block is replaced. */
  refresh: () => void;
}

/** One block action. Returning false means nothing changed. */
type Action = (btn: HTMLElement, blk: HTMLElement | null) => boolean | void;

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

const toggleTableEdit: Action = (_btn, blk) => {
  if (!blk) return false;
  const on = blk.dataset.edit !== "1";
  blk.dataset.edit = on ? "1" : "0";
  // The flag has to reach the table itself, not just the styling. The editor
  // around it is contentEditable, so a table that does not say otherwise
  // takes typing whether or not Edit was ever pressed — which is what let a
  // reader edit a finished table (owner, 2026-12-20).
  const table = blk.querySelector("table");
  if (table) table.setAttribute("contenteditable", on ? "true" : "false");
  if (on) (table?.querySelector("th, td") as HTMLElement | null)?.focus?.();
};

const addRow: Action = (_btn, blk) => {
  const body = blk?.querySelector("tbody");
  if (!blk || !body) return false;
  const cols = blk.querySelectorAll("thead th").length;
  const tr = document.createElement("tr");
  tr.innerHTML = "<td><br></td>".repeat(cols);
  body.appendChild(tr);
};

const removeRow: Action = (_btn, blk) => {
  const rows = blk?.querySelectorAll("tbody tr");
  // The last row never goes: a table with a head and no body is not a table.
  if (!rows || rows.length <= 1) return false;
  rows[rows.length - 1].remove();
};

const addColumn: Action = (_btn, blk) => {
  if (!blk) return false;
  blk.querySelector("thead tr")?.insertAdjacentHTML("beforeend", "<th>New column</th>");
  blk.querySelectorAll("tbody tr").forEach(
    tr => tr.insertAdjacentHTML("beforeend", "<td><br></td>"),
  );
};

const removeColumn: Action = (_btn, blk) => {
  if (!blk || blk.querySelectorAll("thead th").length <= 1) return false;
  blk.querySelectorAll("tr").forEach(tr => tr.lastElementChild?.remove());
};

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
  tedit: toggleTableEdit,
  row: addRow,
  delrow: removeRow,
  col: addColumn,
  delcol: removeColumn,
};

export function useNoteBlocks({ onChange, refresh }: NoteBlocksInput): NoteBlocks {
  const changeRef = useLatest(onChange);
  const refreshRef = useLatest(refresh);

  const onClick = React.useCallback((e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest?.("[data-act]") as HTMLElement | null;
    if (!btn) return;
    const act = btn.getAttribute("data-act") || "";
    // The graph block has its own handler; its actions all start `g-`.
    if (act.startsWith("g-")) return;
    const run = ACTIONS[act];
    if (!run) return;

    e.preventDefault();
    if (run(btn, btn.closest(".blk") as HTMLElement | null) === false) return;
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
