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

import { codeBarHtml, normaliseLang } from "./codeHighlight";

/** Escape text that is going into markup. */
export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"]/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string
  ));
}

/** The remove button every block carries in its corner. */
export const X = '<button class="blk-x" contenteditable="false" data-act="del" '
  + 'title="Remove" aria-label="Remove block">×</button>';

/**
 * The icon each block wears in its header tile, as the `d` of a single
 * stroked path on an 18x18 grid — the same shape the graph kinds already
 * use, and the same visual weight as the study guide's block icons.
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

/** One block's header: the icon tile, the kind, and an optional title. */
export function blockHead(kind: string, label: string, tone: BlockTone, title = ""): string {
  return '<div class="blk-h" contenteditable="false">'
    + `<span class="blk-tile blk-${tone}" aria-hidden="true">`
    + '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" '
    + `stroke-linecap="round" stroke-linejoin="round"><path d="${BLOCK_ICONS[kind] ?? ""}"/></svg>`
    + `</span><span class="blk-kind">${esc(label)}</span>`
    + (title ? `<span class="blk-title">${esc(title)}</span>` : "")
    + "</div>";
}

/** The tile tones, one per kind of block — the study guide's own set. */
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

export const BLOCKS = {
  /** A centred display equation, opened empty so the palette offers itself. */
  math: (tex = "") =>
    `<div class="math" contenteditable="false" data-tex="${esc(tex)}"></div>${TAIL}`,

  matrix: (n: 2 | 3 = 2, values?: string[]) => {
    const v = values
      ?? (n === 2 ? ["3", "1", "2", "4"] : ["2", "0", "1", "1", "3", "2", "1", "1", "1"]);
    const o = matrixOutput(v);
    return `<div class="blk" contenteditable="false" data-blk="matrix" data-n="${n}">${X}`
      + `${blockHead("matrix", "Matrix Calculator", "accent")}<div class="blk-body"><div class="mx">`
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
    return '<div class="blk" data-blk="table" data-edit="0">' + X
      + blockHead("table", "Table", "info")
      + '<button class="tbl-edit" contenteditable="false" data-act="tedit">Edit</button>'
      // `contenteditable="false"` until Edit is pressed: the editor around it
      // is editable, so without this the cells take typing whatever
      // `data-edit` says, and the Edit button only changed how it looked.
      + `<div class="blk-body"><table contenteditable="false"><thead><tr>${h.map(c => `<th>${c}</th>`).join("")}</tr></thead>`
      + `<tbody>${r.map(row => `<tr>${row.map(c => `<td>${c || "<br>"}</td>`).join("")}</tr>`).join("")}</tbody>`
      + '</table></div><div class="tbl-bar" contenteditable="false">'
      + '<button class="sbtn" data-act="row">+ Row</button>'
      + '<button class="sbtn" data-act="col">+ Column</button>'
      + '<button class="sbtn" data-act="delrow">− Row</button>'
      + '<button class="sbtn" data-act="delcol">− Column</button>'
      + '<span style="flex:1"></span>'
      + '<button class="sbtn tbl-del" data-act="del">Delete table</button>'
      + '<button class="sbtn tbl-done" data-act="tedit">Done</button>'
      + `</div></div>${TAIL}`;
  },

  check: (items?: string[]) =>
    '<div class="blk" data-blk="check">' + X
    + blockHead("check", "Checklist", "accent")
    + '<div class="blk-body"><ul class="check">'
    + (items ?? ["First thing to review", "Second thing to review"])
      .map(i => '<li data-done="0"><span class="box" contenteditable="false" '
        + `data-act="check">✓</span><span>${i}</span></li>`).join("")
    + `</ul></div></div>${TAIL}`,

  toggle: (title?: string, body?: string) =>
    '<div class="blk" data-blk="toggle" data-open="1">' + X
    + blockHead("toggle", "Toggle Section", "plum")
    + '<div class="tg-head"><button class="tg-arrow" contenteditable="false" '
    + 'data-act="open" aria-label="Show or hide">▶</button>'
    + `<div class="tg-title">${title || "Worked example"}</div></div>`
    + `<div class="tg-body"><p>${body || "Write the steps here."}</p></div></div>${TAIL}`,

  qa: (q?: string, a?: string) =>
    '<div class="blk" data-blk="qa" data-open="0">' + X
    + blockHead("qa", "Practice Question", "amber")
    + `<div class="blk-body"><div class="qa-q">${q || "Write a question to test yourself."}</div></div>`
    + '<div class="tbl-bar" contenteditable="false">'
    + '<button class="sbtn" data-act="open">Show Answer</button></div>'
    + `<div class="qa-a">${a || "Write the answer here."}</div></div>${TAIL}`,

  card: (front?: string, back?: string) =>
    '<div class="blk" data-blk="card" data-open="0">' + X
    + blockHead("card", "Flashcard", "err")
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
    return `<div class="blk code" data-blk="code" data-lang="${esc(id)}">` + X
      + blockHead("code", "Code", "neutral")
      + codeBarHtml(id)
      + `<div class="blk-body"><pre class="code-ed" spellcheck="false"><code class="hljs">${CODE_SEED}</code></pre></div>`
      + `</div>${TAIL}`;
  },

  divider: () => `<hr>${TAIL}`,
};

/** What the Insert menu lists, in the design's order. */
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
    label: "Checklist", desc: "Tick items off as you review",
    icon: "check", tone: "accent", html: () => BLOCKS.check(),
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

/** A graph's header: the same frame as every other block, wearing the icon
 *  and name of the kind it is currently drawing. */
export function graphHead(kind: string): string {
  const k = GRAPH_KINDS.find(g => g.key === kind) ?? GRAPH_KINDS[0];
  return '<div class="blk-h" contenteditable="false">'
    + '<span class="blk-tile blk-info" aria-hidden="true">'
    + '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" '
    + `stroke-linecap="round" stroke-linejoin="round"><path d="${k.icon}"/></svg>`
    + `</span><span class="blk-kind">${esc(k.label)} graph</span></div>`;
}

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
