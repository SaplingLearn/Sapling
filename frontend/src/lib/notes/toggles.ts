/**
 * Toggles and practice questions: a line of text with more tucked under it.
 *
 * The two are one block with different prompts (`blocks.ts`), and they behave
 * the way a toggle does in every common notebook app. The whole key table is in
 * docs/superpowers/specs/2026-12-27-notes-toggles-design.md.
 *
 * Plain DOM functions, like `checklistKeys.ts`: a key handler answers whether
 * it took the key, and whatever it does not take is the browser's own.
 */
import { BLOCKS, toggleParts } from "./blocks";
import { caretAtEnd, caretAtStart } from "./checklistKeys";

export const TOGGLE = '.blk[data-blk="toggle"], .blk[data-blk="qa"]';

/** Things that are content although they hold no text. */
const SOLID = "img, svg, hr, table, input, li, .math, .imath, .blk";

/** The prompts older notes saved as if the student had written them. */
const OLD_PROMPTS = new Set([
  "Write a question to test yourself.", "Write the answer here.", "Write the steps here.",
]);

type Holder = Element | DocumentFragment;

const textOf = (el: Holder) => (el.textContent ?? "").replace(/\u200b/g, "");
const hasContent = (el: Holder) => !!textOf(el).trim() || !!el.querySelector(SOLID);
const isBlankLine = (el: Element | null): el is HTMLElement => el?.tagName === "P" && !hasContent(el);

const titleOf = (blk: Element) => blk.querySelector<HTMLElement>(":scope > .tg-head > .tg-title")!;
const bodyOf = (blk: Element) => blk.querySelector<HTMLElement>(":scope > .tg-body")!;

function newLine(...nodes: Node[]): HTMLParagraphElement {
  const p = document.createElement("p");
  if (nodes.length) p.append(...nodes);
  else p.innerHTML = "<br>";
  return p;
}

const bodyIsEmpty = (body: HTMLElement) =>
  body.children.length <= 1 && isBlankLine(body.firstElementChild);

function markEmpty(el: HTMLElement, empty: boolean): void {
  if (empty) el.dataset.empty = "1";
  else delete el.dataset.empty;
}

function markPrompts(blk: Element): void {
  markEmpty(titleOf(blk), !hasContent(titleOf(blk)));
  markEmpty(bodyOf(blk), bodyIsEmpty(bodyOf(blk)));
}

/** Open or close one. A caret in what gets hidden goes to the title. */
export function setToggleOpen(blk: HTMLElement, open: boolean): void {
  blk.dataset.open = open ? "1" : "0";
  blk.querySelector(":scope > .tg-head > .tg-arrow")?.setAttribute("aria-expanded", String(open));
  const at = window.getSelection()?.anchorNode ?? null;
  if (!open && at && bodyOf(blk).contains(at)) caretAtEnd(titleOf(blk));
}

// ── what is already saved ──────────────────────────────────────────────────

const LINE_TAGS = /^(P|UL|OL|H[1-6]|PRE|BLOCKQUOTE|TABLE|HR|DIV)$/;

/** Loose nodes as lines: runs of text become paragraphs, bare `<div>`s open up. */
function toLines(nodes: Node[]): Element[] {
  const out: Element[] = [];
  let run: HTMLElement | null = null;
  for (const n of nodes) {
    if (n instanceof HTMLElement && LINE_TAGS.test(n.tagName)) {
      run = null;
      const wrapper = n.tagName === "DIV" && !n.matches(".math, .blk");
      out.push(...(wrapper ? toLines([...n.childNodes]) : [n]));
    } else if (run) {
      run.append(n);
    } else if (n instanceof Element || n.textContent?.trim()) {
      run = newLine(n);
      out.push(run);
    }
  }
  return out;
}

function isCurrent(blk: HTMLElement): boolean {
  const [handle, head, body] = blk.children;
  return blk.children.length === 3 && handle.className === "blk-handle"
    && head.className === "tg-head" && head.children.length === 2
    && head.children[0].className === "tg-arrow" && !head.children[0].textContent && head.children[1].className === "tg-title"
    && body.className === "tg-body" && toLines([...body.childNodes]).length > 0
    && ![...body.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim())
    && body.firstElementChild?.tagName !== "BR";
}

/**
 * Put a toggle into the current shape, keeping every word in it. Enter used to
 * make a second title or question, so there can be several: the first is the
 * title, and the rest open the content.
 */
function rebuild(blk: HTMLElement): void {
  const take = (sel: string) => [...blk.querySelectorAll(sel)]
    .filter(e => e.closest(".blk") === blk)
    .map(e => { e.remove(); return e; })
    .filter(e => hasContent(e) && !OLD_PROMPTS.has(textOf(e).trim()))
    .map(e => [...e.childNodes]);
  const [title = [], ...extra] = take(".tg-title, .qa-q");
  const bodies = take(".tg-body, .qa-a");
  take(".blk-handle, .blk-x, .blk-h, .tbl-bar, .tg-arrow");
  const rest = hasContent(blk) ? [...blk.childNodes] : [];

  const lines = [...extra.map(nodes => newLine(...nodes)), ...toLines([...bodies.flat(), ...rest])];
  blk.innerHTML = toggleParts("", "", blk.dataset.open === "1");
  if (title.length) titleOf(blk).replaceChildren(...title);
  if (lines.length) bodyOf(blk).replaceChildren(...lines);
}

/** Bring every saved toggle up to date, and close the questions that have an answer. */
export function loadToggles(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(TOGGLE).forEach(blk => {
    if (!isCurrent(blk)) rebuild(blk);
    markPrompts(blk);
    const answered = blk.dataset.blk === "qa" && !bodyIsEmpty(bodyOf(blk));
    const unanswered = blk.dataset.blk === "qa" && !answered;
    setToggleOpen(blk, unanswered || (!answered && blk.dataset.open === "1"));
  });
}

// ── where the caret is ─────────────────────────────────────────────────────

interface Spot {
  range: Range;
  /** The toggle the caret is in, if any, and which part of it. */
  blk: HTMLElement | null;
  title: HTMLElement | null;
  body: HTMLElement | null;
  /** The line of the note, or of the toggle's content, that holds the caret. */
  line: HTMLElement | null;
}

function spot(): Spot | null {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const at = range.startContainer;
  const el = at instanceof Element ? at : at.parentElement;
  const holder = el?.closest<HTMLElement>(".tg-title, .tg-body, [data-notes]");
  if (!el || !holder) return null;
  let line: Node | null = at === holder ? null : at;
  while (line && line.parentNode !== holder) line = line.parentNode;
  return {
    range,
    blk: holder.closest<HTMLElement>(TOGGLE),
    title: holder.matches(".tg-title") ? holder : null,
    body: holder.matches(".tg-body") ? holder : null,
    line: line instanceof HTMLElement ? line : null,
  };
}

/** Whether nothing lies between the caret and one end of an element. */
function caretIsAt(end: "start" | "end", el: HTMLElement, caret: Range): boolean {
  const between = document.createRange();
  between.selectNodeContents(el);
  if (end === "start") between.setEnd(caret.startContainer, caret.startOffset);
  else between.setStart(caret.endContainer, caret.endOffset);
  const part = between.cloneContents();
  return !textOf(part) && !part.querySelector(SOLID);
}

// ── the keys ───────────────────────────────────────────────────────────────

/** Back to ordinary lines, in place. */
function unwrap(blk: HTMLElement): void {
  const body = bodyOf(blk);
  const first = newLine(...titleOf(blk).childNodes);
  blk.replaceWith(first, ...(bodyIsEmpty(body) ? [] : body.childNodes));
  caretAtStart(first);
}

function enterInTitle({ range, blk, title }: Spot): boolean {
  if (!blk || !title?.contains(range.endContainer)) return false;
  const body = bodyOf(blk);
  if (!hasContent(title) && bodyIsEmpty(body)) { unwrap(blk); return true; }
  if (range.collapsed && hasContent(title) && caretIsAt("start", title, range)) {
    blk.before(newLine());
    return true;
  }
  range.deleteContents();
  const after = document.createRange();
  after.selectNodeContents(title);
  after.setStart(range.startContainer, range.startOffset);
  const tail = after.extractContents();
  if (hasContent(tail)) {
    const line = newLine(tail);
    if (bodyIsEmpty(body)) body.replaceChildren(line);
    else body.prepend(line);
  }
  if (!hasContent(title)) title.innerHTML = "<br>";
  setToggleOpen(blk, true);
  caretAtStart(body.firstElementChild as HTMLElement);
  markPrompts(blk);
  return true;
}

/** Enter on the empty last line inside: out, onto the line below. */
function enterInBody({ range, blk, body, line }: Spot): boolean {
  if (!blk || !body || !range.collapsed || !isBlankLine(line) || line.nextElementSibling) return false;
  if (body.children.length > 1) line.remove();
  let next = blk.nextElementSibling;
  if (!isBlankLine(next)) {
    next = newLine();
    blk.after(next);
  }
  caretAtStart(next as HTMLElement);
  markPrompts(blk);
  return true;
}

function backspace(at: Spot): boolean {
  const { range, blk, title, body, line } = at;
  if (!range.collapsed) return false;
  if (blk && title) {
    if (!caretIsAt("start", title, range)) return false;
    unwrap(blk);
    return true;
  }
  if (!line || !/^(P|H[1-6])$/.test(line.tagName) || !caretIsAt("start", line, range)) return false;

  const before = line.previousElementSibling as HTMLElement | null;
  if (blk && body && !before) {
    if (isBlankLine(line) && line.nextElementSibling) line.remove();
    caretAtEnd(titleOf(blk));
    markPrompts(blk);
    return true;
  }
  if (!before?.matches(TOGGLE)) return false;
  // Joining the line onto a closed toggle would hide it, so only the caret goes.
  if (isBlankLine(line) && line.nextElementSibling) line.remove();
  caretAtEnd(before.dataset.open === "1" ? bodyOf(before).lastElementChild as HTMLElement : titleOf(before));
  return true;
}

function forwardDelete({ range, title, line }: Spot): boolean {
  if (!range.collapsed) return false;
  if (title) return caretIsAt("end", title, range);
  const next = line?.nextElementSibling;
  if (!line || !next?.matches(TOGGLE) || !caretIsAt("end", line, range)) return false;
  if (isBlankLine(line)) {
    line.remove();
    caretAtStart(titleOf(next));
  }
  return true;
}

/**
 * A triple click on a title selects up to the start of the line below it, and
 * deleting or typing over that would pull the line up into the title. Bring the
 * selection back to the title when nothing past it was really selected.
 */
function keepSelectionInTitle({ range, title }: Spot): void {
  if (!title || range.collapsed || title.contains(range.endContainer)) return;
  const past = document.createRange();
  past.setStartAfter(title);
  past.setEnd(range.endContainer, range.endOffset);
  const picked = past.cloneContents();
  picked.querySelectorAll(".blk-handle").forEach(h => h.remove());
  if (textOf(picked).trim()) return;
  const sel = window.getSelection();
  sel?.setBaseAndExtent(range.startContainer, range.startOffset, title, title.childNodes.length);
}

export interface ToggleKey { key: string; shiftKey: boolean; mod: boolean }

/** One key, wherever the caret is. True when it was taken. */
export function handleToggleKeyDown({ key, shiftKey, mod }: ToggleKey): boolean {
  const named = key === "Enter" || key === "Backspace" || key === "Delete";
  const start = named || (key.length === 1 && !mod) ? spot() : null;
  if (start) keepSelectionInTitle(start);
  if (!named) return false;
  const at = spot();
  if (!at) return false;
  if (key === "Enter") {
    if (shiftKey || !at.blk) return false;
    if (mod) { setToggleOpen(at.blk, at.blk.dataset.open !== "1"); return true; }
    return at.title ? enterInTitle(at) : enterInBody(at);
  }
  if (mod) return false;
  return key === "Backspace" ? backspace(at) : forwardDelete(at);
}

// ── typing ─────────────────────────────────────────────────────────────────

const SHORTCUT = /^>[ \u00a0]$/;

/** `>` and a space on an empty line, Notion's shortcut for one. */
function startFromShortcut(line: HTMLElement): void {
  const tmp = document.createElement("div");
  tmp.innerHTML = BLOCKS.toggle();
  const blk = tmp.firstElementChild as HTMLElement;
  // The block brings an empty line to follow it, needed only at the very end.
  line.replaceWith(...(line.nextElementSibling ? [blk] : tmp.childNodes));
  caretAtStart(titleOf(blk));
}

/** A selection deleted across a toggle's parts can take one of them with it. */
function repair(blk: HTMLElement): void {
  const at = window.getSelection()?.anchorNode ?? null;
  const inBlock = !!at && blk.contains(at);
  const inBody = !!at && !!bodyOf(blk)?.contains(at);
  rebuild(blk);
  if (inBlock) caretAtEnd(inBody ? bodyOf(blk).lastElementChild as HTMLElement : titleOf(blk));
}

/** Run after every editor `input`: the shortcut, and which prompts show. */
export function handleToggleInput(): void {
  const at = window.getSelection()?.anchorNode ?? null;
  const el = at instanceof Element ? at : at?.parentElement ?? null;
  const ed = el?.closest<HTMLElement>("[data-notes]");
  if (!el || !ed) return;
  const line = spot()?.line;
  if (line?.tagName === "P" && SHORTCUT.test(line.textContent ?? "")) startFromShortcut(line);
  ed.querySelectorAll<HTMLElement>(TOGGLE).forEach(blk => {
    if (!isCurrent(blk)) repair(blk);
    markPrompts(blk);
  });
}
