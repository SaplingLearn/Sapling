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
 * This colours code that is only being shown, and works out what language it
 * is. Typing in it is CodeMirror's (`codeMirror.ts`), in the same colours.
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

/** The ids `auto` guesses among when nothing gives it away. */
const AUTO_LANGS = ["python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "sql"];

const KNOWN = new Set(CODE_LANGS.map(l => l.id));

/** The stored id, falling back to auto-detect for anything unrecognised. */
export function normaliseLang(lang: string | null | undefined): string {
  const id = (lang || "").trim();
  return KNOWN.has(id) ? id : "auto";
}

/** The coloured markup for `code`, escaped by highlight.js itself. */
export function codeHtml(code: string, lang: string): string {
  const chosen = normaliseLang(lang);
  const id = chosen === "auto" ? detectLang(code) || "plaintext" : chosen;
  if (id === "plaintext") return escapeHtml(code);
  try {
    return hljs.highlight(code, { language: id, ignoreIllegals: true }).value;
  } catch {
    // An unknown grammar must never cost the user their code.
    return escapeHtml(code);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
}

/** The label the picker shows for a language. */
export const langLabel = (lang: string): string =>
  CODE_LANGS.find(l => l.id === lang)?.label ?? "Plain text";

/** The code in a block. Older browsers' Enter left `<br>`s in some notes. */
export function codeText(codeEl: Element): string {
  if (!codeEl.querySelector("br")) return codeEl.textContent ?? "";
  const copy = codeEl.cloneNode(true) as Element;
  copy.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
  return copy.textContent ?? "";
}

/**
 * What gives each language away, tried in order. highlight.js scores a snippet
 * by how many words it knows, which on a few lines goes wrong: a first Java
 * program comes out as TypeScript.
 */
const TELLS: [lang: string, tell: RegExp][] = [
  ["bash", /^#!.*\b(ba|z)?sh\b/],
  ["html", /^\s*<(!doctype|html|head|body|div|p|h[1-6]|ul|ol|table|form|span|a)\b/i],
  ["cpp", /\bstd::|\bcout\s*<<|\bcin\s*>>|#include\s*<(iostream|vector|string|map|algorithm)>/],
  ["c", /#include\s*[<"][\w/]+\.h[>"]/],
  ["csharp", /^\s*using System\b|\bConsole\.(Write|Read)/m],
  ["java", /\bSystem\.(out|in|err)\b|^\s*import java|\b(public|private|protected)\s+(static|final|abstract|class|interface|void|int|double|boolean|String)\b/m],
  ["go", /^package \w+\s*$|\bfunc (\(\w+ \*?\w+\) )?\w+\(|\bfmt\.\w/m],
  ["rust", /\bfn \w+\s*[(<]|\blet mut\b|\bprintln!/],
  ["sql", /^\s*(select\b[\s\S]+\bfrom|insert into|create table|update \w+ set|delete from)\b/i],
  ["python", /^\s*(async )?def \w+\(.*\)[^{]*:|^\s*(class \w+.*|elif .+|for \w+ in .+|if .+|while .+|with .+):\s*(#.*)?$|^\s*(from [\w.]+ )?import [\w., ]+( as \w+)?\s*$/m],
  ["typescript", /^\s*(export )?(interface|type|enum) \w+|[\w)]\??:\s*(string|number|boolean|void|any)\b/m],
  ["javascript", /\b(const|let|var) [\w{[][^=\n]*=|=>|\bconsole\.\w|\bfunction\b.*\(/],
];

/** Below this highlight.js is guessing from a word or two. */
const SURE = 3;

/**
 * What `auto` takes the code for, or "" while there is too little to tell.
 * `current` is kept until something else fits clearly better, so the colours
 * do not flicker between two languages as each letter is typed.
 */
export function detectLang(code: string, current = ""): string {
  const told = TELLS.find(([, tell]) => tell.test(code));
  if (told) return told[0];
  const best = hljs.highlightAuto(code, AUTO_LANGS);
  if (!best.language || best.relevance < SURE) return code.trim() ? current : "";
  if (!current || best.language === current) return best.language;
  const now = hljs.highlight(code, { language: current, ignoreIllegals: true }).relevance;
  return best.relevance > now * 1.3 + 1 ? best.language : current;
}

/**
 * Colour one `.code-ed` in place, for the beat before its editor opens
 * (`codeEditors.ts`) and wherever one never does.
 */
export function highlightCode(pre: HTMLElement): void {
  const codeEl = pre.querySelector("code");
  if (!codeEl) return;
  const blk = pre.closest(".blk") as HTMLElement | null;
  const next = codeHtml(codeText(codeEl), normaliseLang(blk?.dataset.lang));
  if (codeEl.innerHTML === next) return;
  codeEl.innerHTML = next;
  codeEl.className = "hljs";
}

/** The language button and Copy button that sit above a code block. The menu
 *  the first one opens is `components/notes/CodeLangMenu.tsx`. */
export function codeBarHtml(lang: string): string {
  const label = langLabel(normaliseLang(lang));
  return '<div class="code-bar" contenteditable="false">'
    + '<button class="code-lang" data-act="code-lang" type="button" aria-haspopup="menu" '
    + `aria-label="Code language: ${label}"><span>${label}</span>`
    + '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5L6 7.5 9 4.5" fill="none" '
    + 'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg></button>'
    + '<button class="sbtn code-copy" data-act="code-copy" type="button">Copy</button>'
    + "</div>";
}

/**
 * Give a code block from an older note today's bar.
 *
 * Notes are stored as the editor's own markup, so one written before the bar
 * existed holds a bare `<pre class="code-ed">`, and one from before the menu
 * was Sapling's own holds a `<select>`, which the browser draws unreadably on
 * the dark block. Upgrading on load fixes both, and the next save keeps it.
 */
function ensureCodeBar(pre: HTMLElement): void {
  const blk = pre.closest(".blk") as HTMLElement | null;
  if (!blk) return;
  if (!blk.dataset.lang) blk.dataset.lang = "auto";
  const bar = blk.querySelector(".code-bar");
  if (!bar) pre.insertAdjacentHTML("beforebegin", codeBarHtml(blk.dataset.lang));
  else if (bar.querySelector("select")) bar.outerHTML = codeBarHtml(blk.dataset.lang);
}

/** Upgrade and colour every code block under `root`. */
export function highlightAllCode(root: HTMLElement | null): void {
  if (!root) return;
  root.querySelectorAll<HTMLElement>(".code-ed").forEach(pre => {
    ensureCodeBar(pre);
    if (!pre.parentElement?.querySelector(".code-cm")) highlightCode(pre);
  });
}
