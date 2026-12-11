"use client";
/**
 * Syntax colouring for the Notes editor's code blocks.
 *
 * Sapling already has one convention for coloured code — highlight.js's
 * `common` bundle over the GitHub theme, with the theme's low-contrast
 * colours remapped onto our tokens — and the learn artifacts
 * (`learn/chat/artifacts/Block.tsx`) use it. Notes now uses the same library
 * and the same language list rather than inventing a second one, so a Python
 * snippet is coloured the same way wherever a student meets it.
 *
 * The one difference is that a note's code is EDITABLE. The artifacts render
 * code they own, so they can re-render freely; here the user is typing inside
 * the element being rewritten, which is why `highlightCode` saves the caret
 * as a character offset, replaces the markup, and puts the caret back.
 */
import hljs from "highlight.js/lib/common";

export interface CodeLang {
  /** highlight.js's id, and what `data-lang` stores. */
  id: string;
  label: string;
}

/**
 * What the dropdown offers.
 *
 * The same set the learn artifacts guess among — the languages Sapling's
 * courses actually teach — plus the two a student most often pastes notes in
 * (HTML, CSS), "Plain text" for prose-in-a-box, and "Auto-detect" as the
 * default so a pasted snippet colours itself without anyone choosing.
 */
export const CODE_LANGS: CodeLang[] = [
  { id: "auto", label: "Auto-detect" },
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "c", label: "C" },
  { id: "cpp", label: "C++" },
  { id: "csharp", label: "C#" },
  { id: "go", label: "Go" },
  { id: "rust", label: "Rust" },
  { id: "sql", label: "SQL" },
  { id: "bash", label: "Shell" },
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
  { id: "json", label: "JSON" },
  { id: "plaintext", label: "Plain text" },
];

/** The ids `auto` guesses among — the course languages, as the artifacts do. */
const AUTO_LANGS = ["python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "sql"];

const KNOWN = new Set(CODE_LANGS.map(l => l.id));

/** The stored id, falling back to auto-detect for anything unrecognised. */
export function normaliseLang(lang: string | null | undefined): string {
  const id = (lang || "").trim();
  return KNOWN.has(id) ? id : "auto";
}

/** The coloured markup for `code`, escaped by highlight.js itself. */
export function codeHtml(code: string, lang: string): string {
  const id = normaliseLang(lang);
  if (id === "plaintext") return escapeHtml(code);
  try {
    if (id === "auto") return hljs.highlightAuto(code, AUTO_LANGS).value;
    return hljs.highlight(code, { language: id, ignoreIllegals: true }).value;
  } catch {
    // An unknown grammar must never cost the user their code.
    return escapeHtml(code);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
}

/** How many characters precede the caret inside `root`, or null if it is elsewhere. */
function caretOffset(root: HTMLElement): number | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.endContainer)) return null;
  const probe = range.cloneRange();
  probe.selectNodeContents(root);
  probe.setEnd(range.endContainer, range.endOffset);
  return probe.toString().length;
}

/** Put the caret `offset` characters into `root`'s text. */
function setCaret(root: HTMLElement, offset: number): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    if (seen + len >= offset) {
      const range = document.createRange();
      range.setStart(node, Math.max(0, offset - seen));
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return;
    }
    seen += len;
    node = walker.nextNode() as Text | null;
  }
  // Past the end (an empty block, or a trailing newline): sit at the end.
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * Colour one `.code-ed` in place.
 *
 * `textContent` is the source of truth — re-reading it each time means the
 * previous pass's `<span>`s are thrown away rather than nested, so repeated
 * highlighting cannot drift.
 */
export function highlightCode(pre: HTMLElement): void {
  const codeEl = pre.querySelector("code");
  if (!codeEl) return;
  const blk = pre.closest(".blk") as HTMLElement | null;
  const lang = normaliseLang(blk?.dataset.lang);
  const code = codeEl.textContent ?? "";
  const next = codeHtml(code, lang);
  if (codeEl.innerHTML === next) return;

  const offset = caretOffset(codeEl);
  codeEl.innerHTML = next;
  codeEl.className = "hljs";
  if (offset !== null) setCaret(codeEl, offset);
}

/** The language dropdown and Copy button that sit above a code block. */
export function codeBarHtml(lang: string): string {
  const id = normaliseLang(lang);
  const options = CODE_LANGS.map(l =>
    `<option value="${l.id}"${id === l.id ? " selected" : ""}>${l.label}</option>`).join("");
  return '<div class="code-bar" contenteditable="false">'
    + `<select class="code-lang" data-act="code-lang" aria-label="Code language">${options}</select>`
    + '<button class="sbtn code-copy" data-act="code-copy" type="button">Copy</button>'
    + "</div>";
}

/**
 * Give a code block saved before the dropdown existed one now.
 *
 * Notes are stored as the editor's own markup, so every note written before
 * this feature holds a bare `<pre class="code-ed">`. Without this they would
 * keep their old shape for ever — colouring would work (it reads `data-lang`,
 * which defaults to auto) but the student would have no way to choose a
 * language. Adding the bar on load upgrades them in place, and the next save
 * keeps it.
 */
function ensureCodeBar(pre: HTMLElement): void {
  const blk = pre.closest(".blk") as HTMLElement | null;
  if (!blk || blk.querySelector(".code-bar")) return;
  if (!blk.dataset.lang) blk.dataset.lang = "auto";
  pre.insertAdjacentHTML("beforebegin", codeBarHtml(blk.dataset.lang));
}

/** Upgrade and colour every code block under `root`. */
export function highlightAllCode(root: HTMLElement | null): void {
  if (!root) return;
  root.querySelectorAll<HTMLElement>(".code-ed").forEach(pre => {
    ensureCodeBar(pre);
    highlightCode(pre);
  });
}
