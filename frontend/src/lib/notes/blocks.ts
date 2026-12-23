/**
 * The HTML of every block the Notes editor can insert.
 *
 * The editor is a `contentEditable`, so a block IS markup: these builders
 * produce exactly the shapes `library-notes.css` styles and `useNoteBlocks`
 * drives, and exactly the shapes that round-trip through a save and reload.
 *
 * Ported from `BLK` in `designs/Sapling Notes.dc.html`, verbatim apart from
 * the escaping helper being shared.
 */

import { checkBoxHTML } from "./checklistKeys";
import { codeBarHtml, normaliseLang } from "./codeHighlight";

/** Escape text that is going into markup. */
export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"]/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string
  ));
}

/**
 * The remove handle every block carries, in the left margin outside the text
 * column rather than in a corner of a card: no product studied draws
 * anything on a block at rest, and hover reveals a control outside the
 * content, never inside it (notes-block-spec.md §1). The handle is still
 * reached by keyboard — it stays in tab order at `opacity: 0` and shows
 * itself on `:focus-visible` the same way it shows on hover (owner,
 * 2026-12-22, replacing the card-corner `.blk-x`).
 */
export const REMOVE_HANDLE = '<button class="blk-handle" contenteditable="false" data-act="del" '
  + 'title="Remove" aria-label="Remove block">×</button>';

/**
 * The icon each block kind wears in the Insert menu's picker tile, as the `d`
 * of a single stroked path on an 18x18 grid — the same shape the graph kinds
 * already use. Blocks no longer wear this icon themselves (no product studied
 * draws a category icon on a block at rest, notes-block-spec.md §1); the menu
 * keeps it as a picture of what each item inserts, which is exactly the job
 * Notion's own `/`-menu icons do.
 */
export const BLOCK_ICONS: Record<string, string> = {
  math: "M4.5 4h9l-5 5 5 5h-9",
  matrix: "M6.5 3.5H4.5v11h2M11.5 3.5h2v11h-2M8 7h.5M10 7h.5M8 11h.5M10 11h.5",
  table: "M2.5 4.5h13v9h-13zM2.5 8h13M7 4.5v9",
  check: "M2.5 5.2l1.4 1.4L6.8 3.8M2.5 12.2l1.4 1.4 2.9-2.8M9.5 5h6M9.5 12h6",
  toggle: "M4 5.5l3.2 3.5L4 12.5M9.5 9h6",
  qa: "M7 6.6A2.2 2.2 0 0 1 9 5.2a2.1 2.1 0 0 1 .8 4.1c-.5.2-.8.6-.8 1.1M9 13h.01",
  card: "M3.5 6.5h9v7h-9zM6 4.5h8.5v7",
  code: "M6.5 6L3.5 9l3 3M11.5 6l3 3-3 3",
  divider: "M3 9h12",
};

/** The Insert menu's tile tones, one per kind of block — the study guide's
 *  own set. Blocks no longer wear a tone themselves; only the picker does. */
export type BlockTone = "info" | "err" | "accent" | "amber" | "plum" | "neutral";

/** The line a new code block starts with — a comment and a newline, so the
 *  caret has a line of its own to type on. */
const CODE_SEED = "// Type your code here" + String.fromCharCode(10);

/** A trailing empty paragraph, so there is always somewhere to type after a block. */
const TAIL = "<p><br></p>";

/** The determinant of a flat 2×2 or 3×3 matrix. */
export function det(m: number[]): number {
  if (m.length === 4) return m[0] * m[3] - m[1] * m[2];
  return m[0] * (m[4] * m[8] - m[5] * m[7])
    - m[1] * (m[3] * m[8] - m[5] * m[6])
    + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

/** What the matrix calculator says under its grid. */
export function matrixOutput(values: string[]): { out: string; note: string } {
  const n = values.map(v => parseFloat(v));
  if (n.some(Number.isNaN)) return { out: "det = <b>?</b>", note: "Fill every entry." };
  const d = Math.round(det(n) * 1000) / 1000;
  return {
    out: `det = <b>${d}</b>`,
    note: d === 0
      ? "Zero determinant: not invertible, columns are dependent."
      : `Invertible. Scales area by ${Math.abs(d)}${d < 0 ? " and flips orientation" : ""}.`,
  };
}

/** A table's row and column controls. Exported so a table saved with older
 *  controls can be given these (`legacyBlocks.ts`); the backend copies them
 *  onto a generated table (`doc_notes.py`). */
export const TABLE_BAR = '<div class="tbl-bar" contenteditable="false">'
  + '<button class="sbtn" data-act="rowabove" aria-label="Insert row above">Row above</button>'
  + '<button class="sbtn" data-act="rowbelow" aria-label="Insert row below">Row below</button>'
  + '<button class="sbtn" data-act="colleft" aria-label="Insert column left">Column left</button>'
  + '<button class="sbtn" data-act="colright" aria-label="Insert column right">Column right</button>'
  + '<button class="sbtn" data-act="delrow" aria-label="Delete this row">Delete row</button>'
  + '<button class="sbtn" data-act="delcol" aria-label="Delete this column">Delete column</button>'
  + '<span style="flex:1"></span>'
  + '<button class="sbtn tbl-del" data-act="del" aria-label="Delete table">Delete table</button>'
  + '</div>';

export const BLOCKS = {
  /** A centred display equation, opened empty so the palette offers itself. */
  math: (tex = "") =>
    `<div class="math" contenteditable="false" data-tex="${esc(tex)}"></div>${TAIL}`,

  matrix: (n: 2 | 3 = 2, values?: string[]) => {
    const v = values
      ?? (n === 2 ? ["3", "1", "2", "4"] : ["2", "0", "1", "1", "3", "2", "1", "1", "1"]);
    const o = matrixOutput(v);
    return `<div class="blk" contenteditable="false" data-blk="matrix" data-n="${n}">${REMOVE_HANDLE}`
      + '<div class="blk-body"><div class="mx">'
      + `<div class="mx-grid" style="grid-template-columns: repeat(${n}, auto);">`
      + v.map(x => `<input type="text" inputmode="decimal" value="${esc(x)}" `
        + 'aria-label="Matrix entry">').join("")
      + `</div><div><div class="mx-out">${o.out}</div>`
      + `<div class="mx-note">${esc(o.note)}</div></div></div></div>`
      + `<div class="tbl-bar"><button class="sbtn ${n === 2 ? "on" : ""}" data-act="mx2">2 × 2</button>`
      + `<button class="sbtn ${n === 3 ? "on" : ""}" data-act="mx3">3 × 3</button></div></div>${TAIL}`;
  },

  table: (head?: string[], rows?: string[][]) => {
    const h = head ?? ["Term", "Meaning", "Example"];
    const r = rows ?? [["", "", ""], ["", "", ""]];
    // No Edit gate and no `contenteditable="false"` on the table: a table is
    // editable the instant you click a cell, like every product studied
    // (notes-block-spec.md §5, owner 2026-12-22 — reversing the 2026-12-20
    // report that asked for the gate). The six row/column controls below are
    // DIRECTIONAL, relative to the cell the caret is in, replacing the old
    // always-append-at-the-end `+ Row`/`+ Column`; `useNoteBlocks.ts` resolves
    // which cell that is and `tableKeys.ts` does the DOM work.
    return '<div class="blk" data-blk="table">' + REMOVE_HANDLE
      + `<div class="blk-body"><table><thead><tr>${h.map(c => `<th>${c}</th>`).join("")}</tr></thead>`
      + `<tbody>${r.map(row => `<tr>${row.map(c => `<td>${c || "<br>"}</td>`).join("")}</tr>`).join("")}</tbody>`
      + `</table></div>${TABLE_BAR}</div>${TAIL}`;
  },

  /**
   * A checklist is ordinary document content now, not a widget (owner,
   * 2026-12-22: "that can just be interweaved into actual text"; see
   * notes-block-spec.md §3): a bare `<ul class="check">` sitting directly
   * in the document flow, like Sapling's own bullet/numbered lists, with
   * no `.blk` card, no header and no remove handle. It opens with ONE
   * empty item so the caret lands ready to type — `checklistKeys.ts` owns
   * what Enter, Backspace, Tab and the `[]`+space shortcut do to it.
   */
  check: () =>
    `<ul class="check"><li data-done="0">${checkBoxHTML()}<span><br></span></li></ul>${TAIL}`,

  toggle: (title?: string, body?: string) =>
    '<div class="blk" data-blk="toggle" data-open="1">' + REMOVE_HANDLE
    + '<div class="tg-head"><button class="tg-arrow" contenteditable="false" '
    + 'data-act="open" aria-label="Show or hide">▶</button>'
    + `<div class="tg-title">${title || "Worked example"}</div></div>`
    + `<div class="tg-body"><p>${body || "Write the steps here."}</p></div></div>${TAIL}`,

  qa: (q?: string, a?: string) =>
    '<div class="blk" data-blk="qa" data-open="0">' + REMOVE_HANDLE
    + `<div class="blk-body"><div class="qa-q">${q || "Write a question to test yourself."}</div></div>`
    + '<div class="tbl-bar" contenteditable="false">'
    + '<button class="sbtn" data-act="open">Show Answer</button></div>'
    + `<div class="qa-a">${a || "Write the answer here."}</div></div>${TAIL}`,

  card: (front?: string, back?: string) =>
    '<div class="blk" data-blk="card" data-open="0">' + REMOVE_HANDLE
    + `<div class="blk-body"><div class="fc-face fc-front">${front || "Front"}</div>`
    + `<div class="fc-face fc-back">${back || "Back"}</div></div>`
    + '<div class="tbl-bar" contenteditable="false">'
    + `<button class="sbtn" data-act="open">Flip Card</button></div></div>${TAIL}`,

  /**
   * A code block carries its language on the block itself (`data-lang`) and
   * in the `selected` ATTRIBUTE of its option — the attribute, not the
   * property, because only the attribute survives the block being saved as
   * `innerHTML` and read back. `codeHighlight` colours the `<pre>` from
   * `data-lang`.
   */
  code: (lang?: string) => {
    const id = normaliseLang(lang);
    return `<div class="blk code" data-blk="code" data-lang="${esc(id)}">` + REMOVE_HANDLE
      + codeBarHtml(id)
      + `<div class="blk-body"><pre class="code-ed" spellcheck="false"><code class="hljs">${CODE_SEED}</code></pre></div>`
      + `</div>${TAIL}`;
  },

  divider: () => `<hr>${TAIL}`,
};

/**
 * Three backticks followed by a space, at the start of an empty paragraph:
 * the universal fenced-code shortcut (CommonMark/GFM; every product studied
 * documents it identically, notes-block-spec.md §4, §7). Mirrors
 * `startChecklistFromShortcut` in checklistKeys.ts — the same plain DOM
 * swap, run from the same delegated `input` handler, rather than a second
 * insertion mechanism. It lives here rather than in codeHighlight.ts because
 * it needs `BLOCKS.code()`'s full markup (the remove handle, the code bar),
 * which `blocks.ts` already builds and `codeHighlight.ts` cannot reach
 * without importing back into this module.
 */
const CODE_SHORTCUT = /^```[  ]$/;

export function startCodeFromShortcut(p: HTMLElement): HTMLElement | null {
  if (p.tagName !== "P" || !CODE_SHORTCUT.test(p.textContent ?? "")) return null;
  const tmp = document.createElement("div");
  tmp.innerHTML = BLOCKS.code();
  const nodes = [...tmp.childNodes];
  const block = nodes.find(n => n.nodeType === 1) as HTMLElement | undefined;
  if (!block) return null;
  p.replaceWith(...nodes);
  return block;
}

/**
 * Run after every editor `input` alongside `handleChecklistInput`: turn a
 * ```` ``` ```` + space paragraph into a code block, and put the caret at
 * the start of its seed line so typing continues straight into the new
 * block — the same "the shortcut you typed is also where you land" rule
 * `startChecklistFromShortcut`'s caller follows.
 */
export function handleCodeShortcutInput(): void {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const p = anchorEl?.closest("p");
  if (!p?.parentElement?.hasAttribute("data-notes")) return;
  const block = startCodeFromShortcut(p as HTMLElement);
  const code = block?.querySelector(".code-ed code") as HTMLElement | null;
  if (!code) return;
  const range = document.createRange();
  range.selectNodeContents(code);
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * What the Insert menu lists, in the design's order.
 *
 * A checklist is not one of them (owner, 2026-12-22: "remove checklist as a
 * thing from inserting"): it belongs with bullets and numbers in the text
 * tools, not the widget menu, so it is made only by the toolbar's checklist
 * button (`toolbarModel.ts`'s `mainTools`, resolved in `useNoteEditor.ts`),
 * which inserts the same bare `BLOCKS.check()` this menu used to.
 */
export interface BlockMenuItem {
  label: string;
  desc: string;
  /** The key into `BLOCK_ICONS`: the menu shows the icon the block wears. */
  icon: string;
  tone: BlockTone;
  /** The markup to insert. Absent for an item the toolbar runs itself. */
  html?: () => string;
  /** An item the toolbar handles rather than inserting markup for: the
   *  inline equation has to open its palette on the span it just made. */
  action?: "equation";
}

export const BLOCK_MENU: BlockMenuItem[] = [
  {
    label: "Math Equation", desc: "Inline, where you are typing",
    icon: "math", tone: "neutral", action: "equation",
  },
  {
    label: "Display Equation", desc: "A centred formula on its own line",
    icon: "math", tone: "neutral", html: () => BLOCKS.math(),
  },
  {
    label: "Matrix Calculator", desc: "Live determinant, 2×2 or 3×3",
    icon: "matrix", tone: "accent", html: () => BLOCKS.matrix(2),
  },
  {
    label: "Table", desc: "Rows and columns you can extend",
    icon: "table", tone: "info", html: () => BLOCKS.table(),
  },
  {
    label: "Toggle Section", desc: "Hide worked examples until needed",
    icon: "toggle", tone: "plum", html: () => BLOCKS.toggle(),
  },
  {
    label: "Practice Question", desc: "Question with a hidden answer",
    icon: "qa", tone: "amber", html: () => BLOCKS.qa(),
  },
  {
    label: "Flashcard", desc: "Front and back you can flip",
    icon: "card", tone: "err", html: () => BLOCKS.card(),
  },
  {
    label: "Code Block", desc: "Type or paste code",
    icon: "code", tone: "neutral", html: () => BLOCKS.code(),
  },
  {
    label: "Divider", desc: "Separate sections",
    icon: "divider", tone: "neutral", html: () => BLOCKS.divider(),
  },
];

/** The five graph kinds the Insert menu offers above the block list. */
export const GRAPH_KINDS: { key: "fn" | "bar" | "line" | "scatter" | "pie"; label: string; icon: string }[] = [
  { key: "fn", label: "Function", icon: "M2 15c3-1 4-10 7-10s4 9 7 10M2 9h14" },
  { key: "bar", label: "Bar", icon: "M3 15V9M7.5 15V4M12 15V7M16 15V11M1.5 15.5h15" },
  { key: "line", label: "Line", icon: "M2 13l4-4 3 2 6-7M1.5 15.5h15" },
  {
    key: "scatter", label: "Scatter",
    icon: "M4 13h.01M7 9h.01M10 11h.01M13 5h.01M15 8h.01M1.5 15.5h15",
  },
  { key: "pie", label: "Pie", icon: "M9 2a7 7 0 1 0 7 7H9z M11 1.5a6 6 0 0 1 5.5 5.5H11z" },
];
