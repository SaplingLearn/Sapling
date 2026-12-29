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
  qa: "M7 6.6A2.2 2.2 0 0 1 9 5.2a2.1 2.1 0 0 1 .8 4.1c-.5.2-.8.6-.8 1.1M9 13h.01",
  card: "M3.5 6.5h9v7h-9zM6 4.5h8.5v7",
  code: "M6.5 6L3.5 9l3 3M11.5 6l3 3-3 3",
  divider: "M3 9h12",
};

/** The Insert menu's tile tones, one per kind of block — the study guide's
 *  own set. Blocks no longer wear a tone themselves; only the picker does. */
export type BlockTone = "info" | "err" | "accent" | "amber" | "neutral";

/**
 * What is inside a toggle: its remove handle, the line that is always seen, and
 * the content under it. An empty part has no text, only `data-empty`, which the
 * stylesheet draws the prompt from.
 */
export function toggleParts(title = "", body = "", open = true): string {
  return REMOVE_HANDLE
    + '<div class="tg-head"><button class="tg-arrow" contenteditable="false" data-act="open" '
    + `aria-label="Show or hide" aria-expanded="${open}"></button>`
    + `<div class="tg-title"${title ? "" : ' data-empty="1"'}>${title || "<br>"}</div></div>`
    + `<div class="tg-body"${body ? "" : ' data-empty="1"'}><p>${body || "<br>"}</p></div>`;
}

/**
 * What is inside a flashcard block: its cards, and the buttons for studying and
 * for editing them, of which the stylesheet shows one set. At rest, on the first
 * card with its front up; `decks.ts` does the rest.
 */
export function cardParts(cards: [front: string, back: string][]): string {
  const face = (side: "front" | "back", text: string) =>
    `<div class="fc-face fc-${side}"${text ? "" : ' data-empty="1"'}${side === "back" ? ' aria-hidden="true"' : ""}>`
    + `${text || "<br>"}</div>`;
  const button = (act: string, label: string) => `<button class="sbtn" data-act="${act}">${label}</button>`;
  const step = (act: string, label: string) =>
    `<button class="sbtn fc-step" data-act="${act}" title="${label}" aria-label="${label}"></button>`;
  return REMOVE_HANDLE + '<div class="blk-body" contenteditable="false">'
    + cards.map(([front, back], i) => `<div class="fc-card"${i ? "" : ' data-on="1"'}>`
      + face("front", front) + face("back", back)
      + '<button class="fc-del" data-act="fc-del" title="Remove card" aria-label="Remove card"></button></div>').join("")
    + '</div><div class="tbl-bar fc-bar" contenteditable="false">'
    + step("fc-prev", "Previous card") + `<span class="fc-at" aria-live="polite">Card 1 of ${cards.length}</span>`
    + step("fc-next", "Next card") + button("open", "Flip") + button("fc-edit", "Edit")
    + button("fc-add", "Add card") + button("fc-make", "Generate from notes") + button("fc-done", "Done") + "</div>";
}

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
    // Bare: a cell takes typing as soon as it is clicked, and everything else
    // a table can do is drawn over it (`components/notes/TableTools.tsx`).
    return '<div class="blk" data-blk="table">'
      + `<div class="blk-body"><table><thead><tr>${h.map(c => `<th>${c}</th>`).join("")}</tr></thead>`
      + `<tbody>${r.map(row => `<tr>${row.map(c => `<td>${c || "<br>"}</td>`).join("")}</tr>`).join("")}</tbody>`
      + `</table></div></div>${TAIL}`;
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

  /**
   * No longer something to insert (owner, 2026-12-28): this is the shape of the
   * ones already in students' notes, which `toggles.ts` keeps working.
   */
  toggle: (title?: string, body?: string) =>
    `<div class="blk" data-blk="toggle" data-open="1">${toggleParts(title, body)}</div>${TAIL}`,

  /** That block with a question's prompts, open so there is somewhere to write. Its answer, once there is one, is hidden. */
  qa: (q?: string, a?: string) =>
    `<div class="blk" data-blk="qa" data-open="${a ? 0 : 1}">${toggleParts(q, a, !a)}</div>${TAIL}`,

  /** One card, blank unless it is given; the deck opens to be written when it is inserted. */
  card: (front = "", back = "") =>
    `<div class="blk" data-blk="card" data-open="0">${cardParts([[front, back]])}</div>${TAIL}`,

  /**
   * Empty: the editor that opens in it (`codeEditors.ts`) shows the prompt.
   *
   * A code block carries its language on the block itself (`data-lang`), and
   * its button names it. `codeHighlight` colours the `<pre>` from `data-lang`.
   */
  code: (lang?: string) => {
    const id = normaliseLang(lang);
    return `<div class="blk code" contenteditable="false" data-blk="code" data-lang="${esc(id)}">` + REMOVE_HANDLE
      + codeBarHtml(id)
      + `<div class="blk-body"><pre class="code-ed" spellcheck="false"><code class="hljs"></code></pre></div>`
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
 * ```` ``` ```` + space paragraph into a code block, and answer with it, so the
 * caller can put the caret where the shortcut was typed: in the new block.
 */
export function handleCodeShortcutInput(): HTMLElement | null {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const p = anchorEl?.closest("p");
  return p?.parentElement?.hasAttribute("data-notes") ? startCodeFromShortcut(p) : null;
}

/**
 * What the Insert menu lists, in the design's order.
 *
 * A checklist is not one of them (owner, 2026-12-22: "remove checklist as a
 * thing from inserting"): it belongs with bullets and numbers in the text
 * tools, not the widget menu, so it is made only by the toolbar's checklist
 * button, which turns the lines the caret is in into one (`noteLists.ts`).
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
