/**
 * Turning lines into a checklist and back, the way the browser's own list
 * commands do bullets and numbers: the line the caret is in, or every line
 * selected, becomes an item where it stands; doing it again gives the lines
 * back; and one kind of list turns into another.
 *
 * The browser has no command for a checklist, and its commands for the other
 * two do not know what a tick box is, so a change to or from a checklist is
 * made here. Plain DOM moves, never `execCommand`: the words keep their nodes,
 * so the caret and any formatting come along.
 */
import { checkBoxHTML } from "./checklistKeys";
import { notesPage } from "./codeEditors";

export type ListKind = "check" | "ul" | "ol";

const LINE = "p, h1, h2, h3, h4, h5, h6, blockquote, div:not([class])";
const INLINE = "a, b, br, code, em, font, i, mark, s, span, strike, strong, sub, sup, u";
/** What holds lines of its own. */
const HOLDER = "td, th, .tg-body, .col, [data-notes]";
const LISTS = ":scope > ul, :scope > ol";

interface Spot { node: Node; offset: number }
/** Part of the page, and where the selection was in it. */
interface Piece { nodes: Node[]; from: Spot | null; to: Spot | null }

export interface ListChange {
  /** The note just before it. */
  before: string;
  undo: () => void;
  redo: () => void;
}

const kindOf = (list: Element): ListKind =>
  list.matches("ul.check") ? "check" : list.tagName === "OL" ? "ol" : "ul";

function newList(kind: ListKind): HTMLElement {
  const list = document.createElement(kind === "ol" ? "ol" : "ul");
  if (kind === "check") list.className = "check";
  return list;
}

const nestedIn = (li: Element) => [...li.querySelectorAll<HTMLElement>(LISTS)];
const isList = (n: Node | null | undefined): n is HTMLElement => n instanceof Element && n.matches("ul, ol");
const inChecklist = (line: Element) => line.tagName === "LI" && !!line.parentElement?.matches("ul.check");

// ── which lines ────────────────────────────────────────────────────────────

/** Whether a selection takes in any of `el`, up to `until`. One that ends at
 *  the very start of a line, as a triple click does, does not take it in. */
function touches(range: Range, el: Element, until?: Element): boolean {
  const own = document.createRange();
  own.selectNodeContents(el);
  if (until) own.setEndBefore(until);
  if (range.collapsed) return own.comparePoint(range.startContainer, range.startOffset) === 0;
  return range.compareBoundaryPoints(Range.START_TO_END, own) > 0
    && range.compareBoundaryPoints(Range.END_TO_START, own) < 0;
}

function linesIn(holder: Element, range: Range): HTMLElement[] {
  const out: HTMLElement[] = [];
  const visit = (el: Element) => {
    if (!touches(range, el)) return;
    if (isList(el)) {
      for (const li of el.children) {
        if (li.tagName !== "LI") continue;
        const nested = nestedIn(li);
        if (touches(range, li, nested[0])) out.push(li as HTMLElement);
        nested.forEach(visit);
      }
    } else if (el.matches(LINE)) {
      const inner = [...el.children].filter(c => c.matches(`${LINE}, ul, ol`));
      if (inner.length) inner.forEach(visit);
      else out.push(el as HTMLElement);
    }
  };
  [...holder.children].forEach(visit);
  return out;
}

/**
 * Words typed straight into an empty note or a table cell are in no line yet.
 * Puts them in one, and gives back the selection, or null when the caret is
 * in something else that is not a line.
 */
function wrapLoose(holder: Element, range: Range): Range | null {
  const { startContainer, startOffset, endContainer, endOffset } = range;
  if ([...holder.children].some(c => c.contains(startContainer) && !c.matches(INLINE))) return null;
  let p: HTMLElement | null = null;
  for (const n of [...holder.childNodes]) {
    const loose = n instanceof Element ? n.matches(INLINE) : n.nodeType === 3 && (p || n.textContent?.trim());
    if (!loose) { p = null; continue; }
    if (!p) {
      p = document.createElement("p");
      holder.insertBefore(p, n);
    }
    p.append(n);
  }
  if (!holder.children.length) {
    const blank = document.createElement("p");
    blank.append(document.createElement("br"));
    holder.append(blank);
  }
  const at = (n: Node, offset: number) => (n === holder
    ? [holder.childNodes[Math.min(offset, holder.childNodes.length - 1)], 0] as const
    : [n, offset] as const);
  const next = document.createRange();
  next.setStart(...at(startContainer, startOffset));
  next.setEnd(...at(endContainer, endOffset));
  return next;
}

// ── one line at a time ─────────────────────────────────────────────────────

/** Where the contents of a node that is gone went, to follow the caret. */
type Moved = Map<Node, Node>;

function fill(el: HTMLElement): void {
  if (!el.childNodes.length) el.append(document.createElement("br"));
}

/** Give an item what its kind of list needs: a box and a span, or neither. */
function dress(li: HTMLElement, kind: ListKind, moved: Moved): void {
  const box = li.querySelector(":scope > .box");
  if (kind === "check" && !box) {
    const words = document.createElement("span");
    for (const n of [...li.childNodes]) {
      if (isList(n)) continue;
      if (n instanceof Element && n.matches(LINE)) {
        if (words.childNodes.length) words.append(document.createElement("br"));
        words.append(...n.childNodes);
        moved.set(n, words);
        n.remove();
      } else words.append(n);
    }
    fill(words);
    li.insertAdjacentHTML("afterbegin", checkBoxHTML());
    li.firstChild!.after(words);
    li.setAttribute("data-done", "0");
    moved.set(li, words);
  }
  if (kind !== "check" && box) {
    box.remove();
    li.removeAttribute("data-done");
    li.querySelectorAll(":scope > span:not([class]):not([style])").forEach(words => {
      words.replaceWith(...words.childNodes);
      moved.set(words, li);
    });
    fill(li);
  }
  for (const list of nestedIn(li)) {
    if (kindOf(list) === kind) continue;
    const next = newList(kind);
    next.append(...list.childNodes);
    list.replaceWith(next);
    [...next.children].forEach(c => dress(c as HTMLElement, kind, moved));
  }
}

/** Put `nodes` where `li` is in its list, with the items after it below them. */
function splitAt(li: HTMLElement, nodes: Node[]): void {
  const list = li.parentElement!;
  const rest: Node[] = [];
  for (let n = li.nextSibling; n; n = n.nextSibling) rest.push(n);
  const below = list.cloneNode(false) as HTMLElement;
  below.append(...rest);
  list.after(...nodes, ...(below.children.length ? [below] : []));
  if (li.parentElement === list) li.remove();
  if (!list.children.length) list.remove();
}

function toItem(line: HTMLElement, kind: ListKind, moved: Moved): HTMLElement | null {
  const list = newList(kind);
  if (line.tagName === "LI") {
    if (kindOf(line.parentElement!) === kind) return null;
    const mark = document.createElement("li");
    line.replaceWith(mark);
    list.append(line);
    splitAt(mark, [list]);
    dress(line, kind, moved);
    return list;
  }
  const li = document.createElement("li");
  li.append(...line.childNodes);
  fill(li);
  list.append(li);
  line.replaceWith(list);
  moved.set(line, li);
  dress(li, kind, moved);
  return list;
}

/** Back to an ordinary line. A nested item comes all the way out first, with
 *  the items below it kept under it. */
function toLine(li: HTMLElement, moved: Moved): void {
  for (let host = li.parentElement!.parentElement; host?.tagName === "LI"; host = li.parentElement!.parentElement) {
    const list = li.parentElement!;
    const below = list.cloneNode(false) as HTMLElement;
    while (li.nextSibling) below.append(li.nextSibling);
    if (below.children.length) li.append(below);
    host.after(li);
    if (!list.children.length) list.remove();
  }
  const nested = nestedIn(li);
  nested.forEach(n => n.remove());
  dress(li, "ul", moved);
  const p = document.createElement("p");
  p.append(...li.childNodes);
  moved.set(li, p);
  splitAt(li, [p, ...nested]);
}

/** Lists of one kind with nothing between them are one list. */
function join(list: HTMLElement): void {
  const same = (el: Element | null): el is HTMLElement => isList(el) && kindOf(el) === kindOf(list);
  const prev = list.previousElementSibling;
  if (same(prev)) { list.prepend(...prev.childNodes); prev.remove(); }
  const next = list.nextElementSibling;
  if (same(next)) { list.append(...next.childNodes); next.remove(); }
}

// ── taking it back ─────────────────────────────────────────────────────────

const indexIn = (n: Node) => [...n.parentNode!.childNodes].indexOf(n as ChildNode);

function pathTo(root: Node, node: Node): number[] {
  const path: number[] = [];
  for (let n = node; n !== root; n = n.parentNode!) path.unshift(indexIn(n));
  return path;
}
const follow = (root: Node, path: number[]) =>
  path.reduce<Node | undefined>((n, i) => n?.childNodes[i], root);

function select(from: Spot | null, to: Spot | null): void {
  if (!from?.node.isConnected || !to?.node.isConnected) return;
  const at = (s: Spot) => [s.node, Math.min(s.offset, s.node.nodeType === 3
    ? (s.node as Text).length : s.node.childNodes.length)] as const;
  window.getSelection()?.setBaseAndExtent(...at(from), ...at(to));
}

/** A copy of the part of `holder` about to change, and how to swap it back. */
function keep(root: Element, holder: Element, lines: HTMLElement[], range: Range) {
  const topOf = (el: Node) => { let n = el; while (n.parentNode !== holder) n = n.parentNode!; return n; };
  const kids = [...holder.childNodes];
  let first = kids.indexOf(topOf(lines[0]) as ChildNode);
  let last = kids.indexOf(topOf(lines[lines.length - 1]) as ChildNode);
  // A list beside it may be joined to it.
  const beside = (i: number, step: number) => {
    let n = i + step;
    while (kids[n] && kids[n].nodeType !== 1) n += step;
    return isList(kids[n]) ? n : i;
  };
  first = beside(first, -1);
  last = beside(last, 1);
  const below = kids.length - 1 - last;
  const where = pathTo(root, holder);
  const nodes = kids.slice(first, last + 1).map(n => n.cloneNode(true));
  const spot = (node: Node, offset: number): Spot | null => {
    if (node === holder) return null;
    const [top, ...path] = pathTo(holder, node);
    const twin = nodes[top - first] && follow(nodes[top - first], path);
    return twin ? { node: twin, offset } : null;
  };
  let other: Piece = {
    nodes, from: spot(range.startContainer, range.startOffset), to: spot(range.endContainer, range.endOffset),
  };
  let now: Pick<Piece, "from" | "to"> = { from: null, to: null };
  return {
    settled: (from: Spot | null, to: Spot | null) => { now = { from, to }; },
    swap: () => {
      const at = follow(root, where);
      if (!at) return;
      const all = [...at.childNodes];
      const out = all.slice(first, all.length - below);
      const next = all[all.length - below] ?? null;
      out.forEach(n => n.remove());
      other.nodes.forEach(n => at.insertBefore(n, next));
      const { from, to } = other;
      other = { nodes: out, ...now };
      now = { from, to };
      select(from, to);
    },
  };
}

/**
 * Whether bullets or numbers are for this module to make: from a checklist,
 * or bullets right beside one, which the browser would join to it, a checklist
 * being one more bulleted list to it.
 */
function browserCannot(lines: HTMLElement[], kind: ListKind): boolean {
  if (lines.some(inChecklist)) return true;
  const bullets = (l: HTMLElement) => l.tagName === "LI" && kindOf(l.parentElement!) === "ul";
  if (kind !== "ul" || lines.every(bullets)) return false;
  return lines.some(l => {
    const el = l.tagName === "LI" ? l.parentElement! : l;
    return [el.previousElementSibling, el.nextElementSibling].some(e => e?.matches("ul.check"));
  });
}

// ── the commands ───────────────────────────────────────────────────────────

/**
 * Make the lines a selection is in items of a `kind` of list, or, when they
 * are all checklist items already and a checklist is asked for, plain lines.
 *
 * Null when there is nothing here for it to do: no line at the caret, or
 * bullets or numbers asked for where the browser's own command does.
 */
export function setList(root: Element, selection: Range, kind: ListKind): ListChange | null {
  const at = selection.commonAncestorContainer;
  const holder = (at instanceof Element ? at : at.parentElement)?.closest(HOLDER);
  if (!holder || !root.contains(holder)) return null;

  let range = selection;
  let lines = linesIn(holder, range);
  if (kind !== "check" && !browserCannot(lines, kind)) return null;
  if (!lines.length) {
    const wrapped = wrapLoose(holder, range);
    if (!wrapped) return null;
    range = wrapped;
    lines = linesIn(holder, range);
    if (!lines.length) return null;
  }

  const before = notesPage(root as HTMLElement);
  const kept = keep(root, holder, lines, range);
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const moved: Moved = new Map();
  if (kind === "check" && lines.every(inChecklist)) lines.forEach(li => toLine(li, moved));
  else {
    const lists = lines.map(line => toItem(line, kind, moved));
    lists.forEach(list => { if (list?.isConnected) join(list); });
  }

  const now = (node: Node, offset: number): Spot => {
    let n = node;
    while (moved.has(n)) n = moved.get(n)!;
    return { node: n, offset };
  };
  const [from, to] = [now(startContainer, startOffset), now(endContainer, endOffset)];
  select(from, to);
  kept.settled(from, to);
  return { before, undo: kept.swap, redo: kept.swap };
}
