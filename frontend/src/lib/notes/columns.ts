/**
 * Two blocks side by side. A row is `.cols` holding two `.col`, each a small
 * page of its own; `--at` is how much of the row the left one takes. A row
 * that is too narrow for two stacks them, in the stylesheet.
 *
 * A row lasts as long as both its halves do: when one has nothing left in it,
 * what is in the other goes back to the full width.
 */
import { caretAtStart } from "./checklistKeys";

export const ROW = ".cols";
export type Side = "left" | "right";
export type Where = Side | "above" | "below";
export interface Drop { target: HTMLElement; where: Where }

/** The left half's share of its row, in percent. */
const [LEAST, MOST, HALF] = [25, 75, 50];
/** Within this of the middle, a drag settles on it. */
const SNAP = 3;
/** What a caret cannot be put at the end of. */
const NO_CARET = `.blk, .math, hr, ${ROW}`;
/** How much of a block's width, at either end, means "beside it". */
const EDGE = 0.25;

const halves = (row: Element) => [...row.children].filter((c): c is HTMLElement => c.matches(".col"));
const isBlank = (el: Element) => !el.textContent?.trim() && !el.querySelector("img, svg, hr, table, input, .math, .imath, .blk")
  && !el.matches("hr, .math, .blk");

/** What holds the blocks around `node`: its half of a row, or the note. */
export function holderOf(ed: HTMLElement, node: Node | null): HTMLElement {
  const el = node instanceof Element ? node : node?.parentElement;
  const col = el?.closest<HTMLElement>(".col");
  return col && ed.contains(col) ? col : ed;
}

/** The block `node` is in: a line, a list or a widget, never a row of two. */
export function blockAt(ed: HTMLElement, node: Node | null): HTMLElement | null {
  const holder = holderOf(ed, node);
  let at = node;
  while (at && at.parentNode !== holder) at = at.parentNode;
  return at instanceof HTMLElement && !at.matches(ROW) ? at : null;
}

export const rowOf = (block: Element) => block.parentElement?.closest<HTMLElement>(ROW) ?? null;

function blankLine(): HTMLElement {
  const p = document.createElement("p");
  p.append(document.createElement("br"));
  return p;
}

/** Give a row's space back to what is in it. */
export function unwrap(row: HTMLElement): void {
  const inside = halves(row).flatMap(c => [...c.childNodes]);
  row.replaceWith(...(inside.length ? inside : [blankLine()]));
}

/** Undo any row that has lost a half, and leave a line to type on at the end. */
export function tidyRows(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(ROW).forEach(row => {
    const kept = halves(row).filter(c => c.childNodes.length);
    if (kept.length === 2 && row.children.length === 2) return;
    unwrap(row);
  });
  if (root.lastElementChild?.matches(ROW)) root.append(blankLine());
}

function newRow(left: HTMLElement, right: HTMLElement): HTMLElement {
  const row = document.createElement("div");
  row.className = "cols";
  for (const block of [left, right]) {
    const col = document.createElement("div");
    col.className = "col";
    col.append(block);
    row.append(col);
  }
  return row;
}

/** Move `block` next to another one. */
export function placeBlock(root: HTMLElement, block: HTMLElement, { target, where }: Drop): void {
  if (block === target) return;
  const from = block.parentElement;
  if (where === "above") target.before(block);
  else if (where === "below") target.after(block);
  else {
    const mark = document.createComment("");
    target.replaceWith(mark);
    mark.replaceWith(where === "left" ? newRow(block, target) : newRow(target, block));
  }
  // A blank line kept under a widget is no reason to keep its half.
  if (from?.matches(".col") && [...from.children].every(isBlank)) from.replaceChildren();
  tidyRows(root);
}

/** A blank half beside `block`, with the caret in it. */
export function typeBeside(root: HTMLElement, block: HTMLElement, side: Side): void {
  const line = blankLine();
  placeBlock(root, line, { target: block, where: side });
  caretAtStart(line);
}

/** Take `block` out, and the row with it if that was all its half had. */
export function removeBlock(root: HTMLElement, block: HTMLElement): void {
  const from = block.parentElement;
  block.remove();
  if (from?.matches(".col") && [...from.children].every(isBlank)) from.replaceChildren();
  tidyRows(root);
}

/** Set how much of its row the left half takes. */
export function setSplit(row: HTMLElement, percent: number): void {
  const at = Math.round(Math.min(MOST, Math.max(LEAST, percent)));
  if (Math.abs(at - HALF) <= SNAP) row.removeAttribute("style");
  else row.setAttribute("style", `--at: ${at}`);
}

// ── undo ───────────────────────────────────────────────────────────────────

/** Where everything is, to put it back: the nodes themselves, so a code
 *  editor or a chart that is open stays open. */
export function arrangement(root: HTMLElement): () => void {
  const was = [root, ...root.querySelectorAll<HTMLElement>(`${ROW}, .col`)]
    .map(el => ({ el, nodes: [...el.childNodes], style: el.getAttribute("style") }));
  return () => was.forEach(({ el, nodes, style }) => {
    el.replaceChildren(...nodes);
    if (el === root) return;
    if (style) el.setAttribute("style", style);
    else el.removeAttribute("style");
  });
}

// ── where a drag would land ────────────────────────────────────────────────

const gapTo = (from: number, to: number, at: number) => Math.max(from - at, at - to, 0);

/** The one of `els` nearest to a point, up and down or across. */
function nearest(els: HTMLElement[], at: number, across = false): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const gap = across ? gapTo(r.left, r.right, at) : gapTo(r.top, r.bottom, at);
    if (gap < least) [best, least] = [el, gap];
  }
  return best;
}

/** Where `block` would go if it were let go of at this point. */
export function dropAt(root: HTMLElement, block: HTMLElement, x: number, y: number): Drop | null {
  let target = nearest([...root.children] as HTMLElement[], y);
  const row = target?.matches(ROW) ? target : null;
  if (row) {
    const stacked = halves(row)[0].getBoundingClientRect().bottom <= halves(row)[1].getBoundingClientRect().top;
    const col = nearest(halves(row), stacked ? y : x, !stacked);
    target = col && nearest([...col.children] as HTMLElement[], y);
  }
  if (!target || target === block) return null;
  const r = target.getBoundingClientRect();
  // Two to a row, and nothing goes beside a dividing line.
  if (!row && target.tagName !== "HR") {
    if (x < r.left + r.width * EDGE) return { target, where: "left" };
    if (x > r.right - r.width * EDGE) return { target, where: "right" };
  }
  const where = y < (r.top + r.bottom) / 2 ? "above" : "below";
  // Straight above or below where it already is.
  const beside = where === "above" ? target.previousElementSibling : target.nextElementSibling;
  return beside === block ? null : { target, where };
}

// ── the keyboard ───────────────────────────────────────────────────────────

/**
 * Backspace at the very start of a half. In a blank one it gives the row back
 * its width; otherwise it stays put, where the browser would pull the line
 * into the other half. True when the key was dealt with.
 */
export function backspaceInHalf(root: HTMLElement, change: (run: () => void) => void, held = false): boolean {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return false;
  const { startContainer, startOffset } = sel.getRangeAt(0);
  const col = holderOf(root, startContainer);
  if (col === root) return false;
  const before = document.createRange();
  before.setStart(col, 0);
  before.setEnd(startContainer, startOffset);
  if (before.toString() || before.cloneContents().querySelector("br, img, hr, .math, .imath, .blk, li + li")) return false;
  const line = blockAt(root, startContainer);
  // A heading, a list and the like go back to plain text first, as they do anywhere.
  if (line && line.tagName !== "P" && line.tagName !== "DIV") return false;
  // A key held down stops here, rather than going on to what is around the row.
  if (held || ![...col.children].every(isBlank)) return true;
  const row = col.parentElement!;
  const other = halves(row).find(c => c !== col);
  const widget = other?.lastElementChild;
  const near = col === row.firstElementChild ? row.previousElementSibling : widget;
  change(() => {
    col.replaceChildren();
    tidyRows(root);
    if (near && !near.matches(NO_CARET)) {
      const end = document.createRange();
      end.selectNodeContents(near);
      end.collapse(false);
      sel.removeAllRanges();
      sel.addRange(end);
      return;
    }
    // Beside a widget there is no line to go to but the one after it.
    let after = widget?.nextElementSibling as HTMLElement | null | undefined;
    if (widget && (!after || after.matches(NO_CARET))) {
      after = blankLine();
      widget.after(after);
    }
    if (after) caretAtStart(after);
  });
  return true;
}
