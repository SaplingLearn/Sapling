"use client";
/**
 * Puts a real code editor into each of a note's code blocks.
 *
 * What is SAVED does not change: a code block is still its language and a plain
 * `<pre class="code-ed"><code>`. The editor is drawn beside that `<pre>`, writes
 * every change into it, and is left out whenever the page is read
 * (`notesHtml`, `notesText`). So a note opens the same with or without it, and
 * what a save, an export or Clov sees is only ever the code.
 *
 * It is an island in the note's own contenteditable, as in ProseMirror's
 * CodeMirror example: it keeps its typing, its keys and its undo to itself, and
 * the arrow keys carry the caret in and out.
 */
import { caretAtEnd, caretAtStart } from "./checklistKeys";
import { codeText, detectLang, langLabel, normaliseLang } from "./codeHighlight";
import { DECK, restDecks } from "./decks";
import type { CodeView, Edge } from "./codeMirror";

export const CODE = '.blk[data-blk="code"]';

/** On the page while it is open, and never part of the note. */
const LIVE = ".code-cm, .code-found";

/** What a new block used to be filled with, as if the student had typed it. */
const OLD_SEED = "// Type your code here";

/** How long after the last key to look again at what language it is. */
const DETECT_MS = 250;

interface Open { view: CodeView; host: HTMLElement; detect: () => void; stop: () => void }

const open = new Map<HTMLElement, Open>();
const opening = new WeakSet<HTMLElement>();
/** Blocks to put the caret in as soon as their editor is up. */
const wanted = new WeakMap<HTMLElement, Edge>();

let loading: Promise<typeof import("./codeMirror")> | null = null;
function load() {
  loading ??= import("./codeMirror").catch(err => { loading = null; throw err; });
  return loading;
}

const elementOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement ?? null);

/** The code block a place in the page is in, if any. */
export const codeBlockAt = (n: Node | null) => elementOf(n)?.closest<HTMLElement>(CODE) ?? null;

// ── reading the page ───────────────────────────────────────────────────────

/** A language button whose menu is open. */
const OPENED = ".code-lang[aria-expanded]";
/** What a graph draws for the moment: a "Name this axis", and what the pointer is over. */
const PASSING = ".ch-empty, .pl-trace";
const TIP = ".ch-tip[style]";
const DRAWING = ".pl-svg, .ch-svg";

/** The note as it is stored. */
export function notesHtml(root: HTMLElement): string {
  if (!root.querySelector(`${LIVE}, ${OPENED}, ${PASSING}, ${TIP}, ${DECK}`)) return root.innerHTML;
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(`${LIVE}, ${PASSING}`).forEach(n => n.remove());
  copy.querySelectorAll(TIP).forEach(n => { n.textContent = ""; n.removeAttribute("style"); });
  copy.querySelectorAll(OPENED).forEach(n => n.removeAttribute("aria-expanded"));
  restDecks(copy);
  return copy.innerHTML;
}

/** The note as it stands, to tell whether it has changed since. A graph is
 *  drawn again when its place gets wider or narrower, which is no change to
 *  the note: what it shows is in its rows. */
export function notesPage(root: HTMLElement): string {
  const html = notesHtml(root);
  if (!root.querySelector(DRAWING)) return html;
  const copy = document.createElement("template");
  copy.innerHTML = html;
  copy.content.querySelectorAll(DRAWING).forEach(n => { n.replaceChildren(); n.removeAttribute("viewBox"); });
  return copy.innerHTML;
}

/** The note's words. The editors step aside while it is read: they draw line
 *  numbers, and only the lines that are on screen. */
export function notesText(root: HTMLElement): string {
  root.setAttribute("data-reading", "");
  const text = root.innerText;
  root.removeAttribute("data-reading");
  return text;
}

// ── moving between the note and the code ───────────────────────────────────

const isLine = (el: Element | null): el is HTMLElement =>
  !!el && /^(P|H[1-6]|UL|OL|BLOCKQUOTE|PRE)$/.test(el.tagName);

function blankLine(): HTMLParagraphElement {
  const p = document.createElement("p");
  p.innerHTML = "<br>";
  return p;
}

function leave(blk: HTMLElement, edge: Edge): void {
  const side = edge === "before" ? blk.previousElementSibling : blk.nextElementSibling;
  if (side?.matches(CODE)) { focusCode(side as HTMLElement, edge === "before" ? "after" : "before"); return; }
  let line = isLine(side) ? side : null;
  if (!line) {
    line = blankLine();
    blk[edge](line);
  }
  blk.closest<HTMLElement>("[data-notes]")?.focus({ preventScroll: true });
  (edge === "before" ? caretAtEnd : caretAtStart)(line);
}

/** Put the caret in a block's code, now or once its editor has loaded. */
export function focusCode(blk: HTMLElement, edge: Edge = "before"): void {
  const it = open.get(blk);
  if (it) it.view.focus(edge);
  else wanted.set(blk, edge);
}

/** Whether nothing but the edge of the line lies between it and the caret. */
function atEdge(line: Element, caret: Range, edge: Edge, byLine: boolean): boolean {
  const rest = document.createRange();
  rest.selectNodeContents(line);
  if (edge === "before") rest.setEnd(caret.startContainer, caret.startOffset);
  else rest.setStart(caret.startContainer, caret.startOffset);
  if (!rest.toString().replace(/\u200b/g, "")) return true;
  if (!byLine) return false;
  // Up and Down leave from anywhere on the first or last row of a wrapped line.
  const at = caret.getClientRects()[0];
  const box = line.getBoundingClientRect();
  if (!at) return false;
  return edge === "before" ? at.top - box.top < at.height : box.bottom - at.bottom < at.height;
}

const TOWARDS: Record<string, Edge> = {
  ArrowUp: "before", ArrowLeft: "before", Backspace: "before",
  ArrowDown: "after", ArrowRight: "after", Delete: "after",
};

/** The keys that take the caret from the note into the code beside it. */
export function handleCodeKeyDown(key: string): boolean {
  const edge = TOWARDS[key];
  const sel = window.getSelection();
  if (!edge || !sel?.isCollapsed || !sel.rangeCount) return false;
  const line = elementOf(sel.anchorNode)?.closest("p, h1, h2, h3, h4, li, blockquote");
  if (!line || !atEdge(line, sel.getRangeAt(0), edge, key === "ArrowUp" || key === "ArrowDown")) return false;

  const side = edge === "before" ? "previousElementSibling" : "nextElementSibling";
  let from: Element | null = line;
  while (from && !from[side] && !from.parentElement?.matches("[data-notes], .tg-body")) from = from.parentElement;
  const blk = from?.[side];
  if (!blk?.matches(CODE)) return false;
  // Deleting towards the code takes an empty line away, never the code itself.
  if (/^(Backspace|Delete)$/.test(key) && line.tagName === "P" && !line.textContent?.trim()
    && line.nextElementSibling) line.remove();
  focusCode(blk as HTMLElement, edge === "before" ? "after" : "before");
  return true;
}

// ── opening and closing them ───────────────────────────────────────────────

/** The events the note would otherwise take as its own. */
const OWN_EVENTS = ["beforeinput", "input", "keydown", "paste", "copy", "cut", "drop"];

export interface CodeEditorsInput { readOnly: boolean; onChange: () => void }

function start(blk: HTMLElement, make: typeof import("./codeMirror").createCodeView, input: CodeEditorsInput): void {
  const pre = blk.querySelector<HTMLElement>(".code-ed");
  const code = pre?.querySelector("code");
  if (!pre || !code) return;
  const saved = codeText(code);
  if (saved.trim() === OLD_SEED) code.textContent = "";

  const host = document.createElement("div");
  host.className = "code-cm";
  OWN_EVENTS.forEach(e => host.addEventListener(e, ev => ev.stopPropagation()));
  pre.before(host);

  let guess = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const detect = () => {
    const chosen = normaliseLang(blk.dataset.lang);
    guess = chosen === "auto" ? detectLang(codeText(code), guess) : "";
    const lang = guess || chosen;
    view.setLanguage(lang, langLabel(lang === "auto" ? "plaintext" : lang));
    showFound(blk, guess);
  };
  const view = make({
    parent: host,
    code: codeText(code),
    readOnly: input.readOnly,
    onChange: text => {
      code.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(detect, DETECT_MS);
      input.onChange();
    },
    onLeave: edge => leave(blk, edge),
    onDiscard: () => {
      const next = blk.nextElementSibling;
      const line = next?.tagName === "P" && !next.textContent?.trim() ? next as HTMLElement : blankLine();
      if (line !== next) blk.after(line);
      const ed = blk.closest<HTMLElement>("[data-notes]");
      closeOne(blk);
      blk.remove();
      ed?.focus({ preventScroll: true });
      caretAtStart(line);
      input.onChange();
    },
  });
  open.set(blk, { view, host, detect, stop: () => clearTimeout(timer) });
  detect();

  const edge = wanted.get(blk);
  wanted.delete(blk);
  if (edge) view.focus(edge);
}

/** What "Auto-detect" took it for, beside the picker. */
function showFound(blk: HTMLElement, lang: string): void {
  let el = blk.querySelector<HTMLElement>(".code-found");
  if (!lang) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("span");
    el.className = "code-found";
    blk.querySelector(".code-lang")?.after(el);
  }
  const text = langLabel(lang);
  if (el.textContent !== text) el.textContent = text;
}

function closeOne(blk: HTMLElement): void {
  const it = open.get(blk);
  if (!it) return;
  it.stop();
  it.view.destroy();
  it.host.remove();
  open.delete(blk);
}

/** Open an editor in every code block that has none, and close the ones whose
 *  block has left the page. Safe to call after any change to the note. */
export function openCodeEditors(root: HTMLElement | null, input: () => CodeEditorsInput): void {
  for (const [blk, it] of open) if (!blk.isConnected || !blk.contains(it.host)) closeOne(blk);
  root?.querySelectorAll<HTMLElement>(CODE).forEach(blk => {
    if (open.has(blk) || opening.has(blk) || !blk.querySelector(".code-ed code")) return;
    // Its own editor does the typing, so the note's caret has no place in it.
    blk.setAttribute("contenteditable", "false");
    blk.querySelectorAll(LIVE).forEach(n => n.remove());
    opening.add(blk);
    load()
      .then(m => { if (blk.isConnected && !open.has(blk)) start(blk, m.createCodeView, input()); })
      // The code stays readable without it, and the next change tries again.
      .catch(err => console.error("the code editor failed to load", err))
      .finally(() => opening.delete(blk));
  });
}

export function closeCodeEditors(): void {
  [...open.keys()].forEach(closeOne);
}

export function lockCodeEditors(on: boolean): void {
  open.forEach(it => it.view.setReadOnly(on));
}

/** Change a block's language, on its button and in its colours. */
export function setCodeLang(blk: HTMLElement, lang: string): void {
  const id = normaliseLang(lang);
  const btn = blk.querySelector(".code-lang");
  blk.dataset.lang = id;
  btn?.setAttribute("aria-label", `Code language: ${langLabel(id)}`);
  btn?.querySelector("span")?.replaceChildren(langLabel(id));
  open.get(blk)?.detect();
}

/** The toolbar's Undo and Redo, when the caret is in code. */
export function codeHistory(at: Node | null, back: boolean): boolean {
  const it = open.get(codeBlockAt(at) as HTMLElement);
  it?.view.history(back);
  return !!it;
}
