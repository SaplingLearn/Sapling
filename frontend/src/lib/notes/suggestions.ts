/**
 * Clov's suggested changes to a note: finding the line each one is about, and
 * making it. Until the student accepts one, nothing here touches the note.
 *
 * The server has checked that a suggestion's `old` is in the notes as they were
 * sent, in the same plain form as `flatten` (`services/clov/offers.py::_same`).
 */
import { checkBoxHTML } from "./checklistKeys";
import { blockAt } from "./columns";

export interface NoteEdit {
  /** The words that are changed, or the line that new ones go after; "" is the end. */
  old: string;
  /** What to put there; "" takes the words out. */
  new: string;
  add: boolean;
}

/** One change made, as a step for Undo. */
export interface Step { undo: () => void; redo: () => void }

/** What holds a line of text. */
const LINES = "p, h1, h2, h3, h4, li, blockquote, td, th, .tg-title";
/** What the page draws: an equation, a check box, a widget. */
const DRAWN = '[contenteditable="false"]';

const PLAIN: Record<string, string> = { "“": '"', "”": '"', "‘": "'", "’": "'" };

interface At { node: Text; offset: number }

/** A line's words with one space between them, and where each character is. */
function flatten(line: HTMLElement): { text: string; at: At[] } {
  const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, {
    acceptNode: n => {
      const held = n.parentElement?.closest(DRAWN);
      return held && line.contains(held) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  let text = "";
  const at: At[] = [];
  while (walk.nextNode()) {
    const node = walk.currentNode as Text;
    for (let offset = 0; offset < node.data.length; offset += 1) {
      for (const c of PLAIN[node.data[offset]] ?? node.data[offset].normalize("NFKC")) {
        const space = /\s/.test(c);
        if (space && (!text || text.endsWith(" "))) continue;
        text += space ? " " : c;
        at.push({ node, offset });
      }
    }
  }
  return { text, at };
}

const holds = (line: HTMLElement, words: string) => flatten(line).text.includes(words);

/** The line of the note with these words in it, the innermost one. */
export function lineWith(root: HTMLElement, words: string): HTMLElement | null {
  const lines = [...root.querySelectorAll<HTMLElement>(LINES)]
    .filter(line => { const held = line.closest(DRAWN); return !held || held.contains(root); });
  return lines.find(line => holds(line, words) && ![...line.querySelectorAll<HTMLElement>(LINES)].some(l => holds(l, words))) ?? null;
}

/** Where the words are in their line; null when it no longer has them. */
export function rangeOf(line: HTMLElement, words: string): Range | null {
  const { text, at } = flatten(line);
  const from = text.indexOf(words);
  if (!words || from < 0) return null;
  return rangeAt(at, from, from + words.length);
}

function rangeAt(at: At[], from: number, to: number): Range {
  const range = document.createRange();
  const last = at[to - 1];
  if (to > from) {
    range.setStart(at[from].node, at[from].offset);
    range.setEnd(last.node, last.offset + 1);
  } else {
    // Between two characters: after the one before, or before the first.
    const [place, by] = from ? [at[from - 1], 1] : [at[0], 0];
    range.setStart(place.node, place.offset + by);
    range.collapse(true);
  }
  return range;
}

/** What is in each of these, to put it back. */
function contents(els: (HTMLElement | null)[]): () => void {
  const was = els.filter(el => el !== null).map(el => ({ el, nodes: [...el.childNodes] }));
  return () => was.forEach(({ el, nodes }) => el.replaceChildren(...nodes));
}

/** How much of two texts is the same from one end, in whole words. */
function shared(a: string, b: string, back: boolean): number {
  const [x, y] = back ? [[...a].reverse().join(""), [...b].reverse().join("")] : [a, b];
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n += 1;
  if (n === x.length || n === y.length) {
    const longer = x.length > y.length ? x : y;
    if (longer.length === n || longer[n] === " ") return n;
  }
  return x.lastIndexOf(" ", n - 1) + 1;
}

/** Put `words` over `old`, leaving the formatting of what stays the same. */
function reword(line: HTMLElement, old: string, words: string): boolean {
  const { text, at } = flatten(line);
  const start = text.indexOf(old);
  if (start < 0) return false;
  const head = shared(old, words, false);
  const tail = Math.min(shared(old.slice(head), words.slice(head), true), old.length - head, words.length - head);
  const range = rangeAt(at, start + head, start + old.length - tail);
  if (range.cloneContents().querySelector(DRAWN)) return false;
  const { startContainer, startOffset } = range;
  range.deleteContents();
  (startContainer as Text).insertData(startOffset, words.slice(head, words.length - tail));
  return true;
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

function lineOf(tag: string, text: string): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

/** One more item for the list `like` is in. */
function itemLike(like: HTMLElement, text: string): HTMLElement {
  if (!like.closest("ul.check")) return lineOf("li", text);
  const li = lineOf("li", "");
  li.dataset.done = "0";
  li.innerHTML = checkBoxHTML();
  li.append(lineOf("span", text));
  return li;
}

/** New lines as blocks: `##` is a heading, `-` a bullet, `1.` a number. */
export function linesToBlocks(text: string): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  for (const line of text.split("\n").filter(l => l.trim())) {
    const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line);
    if (heading) { blocks.push(lineOf(heading[1].length > 2 ? "h3" : "h2", heading[2].trim())); continue; }
    if (!BULLET.test(line)) { blocks.push(lineOf("p", line.trim())); continue; }
    const tag = /^\s*\d/.test(line) ? "ol" : "ul";
    const last = blocks.at(-1);
    const list = last?.tagName.toLowerCase() === tag ? last : document.createElement(tag);
    if (list !== last) blocks.push(list);
    list.append(lineOf("li", line.replace(BULLET, "").trim()));
  }
  return blocks;
}

/** Whether a note's last line is a blank one, which stays the last. */
const blankEnd = (root: HTMLElement) => {
  const last = root.lastElementChild;
  return last?.tagName === "P" && !last.textContent?.trim() && !last.querySelector(DRAWN) ? last : null;
};

function addAfter(root: HTMLElement, line: HTMLElement | null, text: string): void {
  if (!line) {
    const blank = blankEnd(root);
    if (blank) blank.before(...linesToBlocks(text)); else root.append(...linesToBlocks(text));
    return;
  }
  const lines = text.split("\n").filter(l => l.trim());
  if (line.tagName === "LI" && !lines.some(l => /^\s*#/.test(l))) {
    line.after(...lines.map(l => itemLike(line, l.replace(BULLET, "").trim())));
    return;
  }
  (blockAt(root, line) ?? root.lastElementChild)?.after(...linesToBlocks(text));
}

/** Make a change. Null when the line is not as it was, or what would go holds
 *  something that cannot be written again, such as an equation. */
export function makeEdit(root: HTMLElement, line: HTMLElement | null, edit: NoteEdit): Step | null {
  if (line ? !root.contains(line) || !holds(line, edit.old) : !edit.add) return null;
  const block = line && blockAt(root, line);
  const touched = [root, block?.parentElement ?? null, block, line?.parentElement ?? null, line];
  const undo = contents(touched);
  if (edit.add) addAfter(root, line, edit.new);
  else {
    const at = line!;
    // On a copy, so that Undo puts back the very nodes there were.
    at.replaceChildren(...[...at.childNodes].map(n => n.cloneNode(true)));
    // A cell and a title are one line.
    const lines = at.matches("td, th, .tg-title") ? [edit.new.replace(/\n/g, " ")] : edit.new.split("\n");
    const [first = "", ...more] = lines;
    if (!reword(at, edit.old, first)) { undo(); return null; }
    if (more.length) at.after(...more.map(l => (at.tagName === "LI" ? itemLike(at, l) : lineOf("p", l))));
    // A line with nothing left in it goes, but never a cell or a title.
    if (!edit.new && !flatten(at).text.trim() && !at.querySelector(DRAWN) && at.matches("p, h1, h2, h3, h4, li, blockquote")) {
      const list = at.parentElement;
      at.remove();
      if (list?.matches("ul, ol") && !list.children.length) list.remove();
    }
  }
  return { undo, redo: contents(touched) };
}
