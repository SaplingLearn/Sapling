/**
 * Flashcards: a block that holds a deck of them.
 *
 * There are two ways to see one. Studying shows a card at a time, which a click
 * turns over; editing opens a card out, its front over its back, beside a list of
 * them all that scrolls, as a chart's numbers do beside the chart. Cards are
 * generated the way Study's are (`components/notes/useDeckMaker.tsx`).
 *
 * Both are the same elements, drawn differently (`notes-editor.css`), so there
 * is nothing to copy across. While editing, each side is an editing host of its
 * own inside a part that is not editable: the browser then keeps a deletion or
 * a selection from running out of one side into the next.
 *
 * Which card is up is not part of the note. It is stored at rest: closed, on
 * the first card, front up (`restDeck`).
 */
import { cardParts } from "./blocks";
import { caretAtEnd } from "./checklistKeys";
import { hasContent, markEmpty } from "./toggles";

export const DECK = '.blk[data-blk="card"]';

/** What a new card used to be filled with, as if the student had typed it. */
const OLD_PROMPTS = new Set(["Front", "Back"]);

const bodyOf = (blk: Element) => blk.querySelector<HTMLElement>(":scope > .blk-body")!;
const cardsOf = (blk: Element) => [...bodyOf(blk).querySelectorAll<HTMLElement>(":scope > .fc-card")];
const facesOf = (el: Element) => [...el.querySelectorAll<HTMLElement>(".fc-face")];
const shown = (blk: Element) => cardsOf(blk).findIndex(c => c.hasAttribute("data-on"));
const isBlank = (card: Element) => !facesOf(card).some(hasContent);

export const isEditingDeck = (blk: HTMLElement) => blk.dataset.editing === "1";

/** What only a side that can be typed in carries. */
const TYPED_IN = ["contenteditable", "role", "aria-multiline", "aria-label"];

/** What the list calls a card: how its front starts. */
const nameOf = (card: Element) => facesOf(card)[0].textContent?.replace(/\s+/g, " ").trim().slice(0, 80) || "New card";

/** The list beside the card being written; there is none while studying. */
function listCards(blk: HTMLElement, on: number): void {
  const list = blk.querySelector<HTMLElement>(":scope > .fc-side .fc-list");
  if (!list) return;
  const from = list.scrollTop;
  list.replaceChildren(...(isEditingDeck(blk) ? cardsOf(blk) : []).map((card, i) => {
    const row = document.createElement("div");
    row.className = "fc-item";
    row.innerHTML = `<button class="fc-pick" data-act="fc-pick"><b>${i + 1}</b> <span></span></button>`
      + `<button class="fc-del" data-act="fc-del" title="Remove card" aria-label="Remove card ${i + 1}">×</button>`;
    row.querySelector("span")!.textContent = nameOf(card);
    if (i === on) {
      row.setAttribute("data-on", "1");
      row.firstElementChild!.setAttribute("aria-current", "true");
    }
    return row;
  }));
  // Where it was, moved only as far as shows the card that is open.
  const row = list.children[on] as HTMLElement | undefined;
  list.scrollTop = from;
  if (!row) return;
  const [box, at] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
  if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
  else if (at.top < box.top) list.scrollTop -= box.top - at.top;
}

/** Make the block say which card is up, and which of its sides can be read or typed in. */
function settle(blk: HTMLElement, at: number): void {
  const cards = cardsOf(blk);
  const editing = isEditingDeck(blk);
  const on = Math.min(Math.max(at, 0), cards.length - 1);
  cards.forEach((card, i) => {
    if (i === on) card.setAttribute("data-on", "1");
    else card.removeAttribute("data-on");
    facesOf(card).forEach((face, side) => {
      if (editing) {
        face.removeAttribute("aria-hidden");
        face.setAttribute("contenteditable", "true");
        face.setAttribute("role", "textbox");
        face.setAttribute("aria-multiline", "true");
        face.setAttribute("aria-label", `${side ? "Back" : "Front"} of card ${i + 1}`);
        return;
      }
      TYPED_IN.forEach(a => face.removeAttribute(a));
      const up = side === (i === on && blk.dataset.open === "1" ? 1 : 0);
      if (up) face.removeAttribute("aria-hidden");
      else face.setAttribute("aria-hidden", "true");
    });
  });
  const count = blk.querySelector(".fc-at");
  if (count) count.textContent = `Card ${on + 1} of ${cards.length}`;
  listCards(blk, on);
}

/** Cards are being generated for it. Said on the button, which keeps the focus. */
export function setDeckBusy(blk: HTMLElement, busy: boolean): void {
  if (busy) blk.dataset.busy = "1";
  else delete blk.dataset.busy;
  const button = blk.querySelector('[data-act="fc-make"]');
  if (!button) return;
  button.textContent = busy ? "Generating…" : "Generate from notes";
  if (busy) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
}

/** Leave out the cards nothing was written on; a deck always has one. */
function dropBlank(blk: HTMLElement): void {
  cardsOf(blk).filter(isBlank).forEach(card => { if (cardsOf(blk).length > 1) card.remove(); });
}

/** As it is stored. */
export function restDeck(blk: HTMLElement): void {
  delete blk.dataset.editing;
  blk.dataset.open = "0";
  setDeckBusy(blk, false);
  dropBlank(blk);
  settle(blk, 0);
}

export function restDecks(root: Element): void {
  root.querySelectorAll<HTMLElement>(DECK).forEach(restDeck);
}

/**
 * Bring every saved deck up to date, keeping every word. One used to be a
 * single card with its two sides loose in the block, and Enter could split a
 * side in two.
 */
export function loadDecks(root: Element): void {
  root.querySelectorAll<HTMLElement>(DECK).forEach(blk => {
    const body = blk.querySelector(":scope > .blk-body") ?? blk;
    const cards = [...body.querySelectorAll(":scope > .fc-card")];
    const side = (card: Element, name: string) => [...card.querySelectorAll<HTMLElement>(name)]
      .map(f => { f.remove(); return f; })
      .filter(f => hasContent(f) && !(!cards.length && OLD_PROMPTS.has(f.textContent!.trim())))
      .map(f => f.innerHTML);
    const pairs = (cards.length ? cards : [body]).map((card): [string, string] => {
      card.querySelectorAll(".fc-del, .blk-handle, .tbl-bar").forEach(n => n.remove());
      const front = side(card, ".fc-front");
      const back = side(card, ".fc-back");
      if (hasContent(card)) back.push(card.innerHTML);
      return [front.join("<br>"), back.join("<br>")];
    });
    blk.innerHTML = cardParts(pairs);
    restDeck(blk);
  });
}

// ── studying ───────────────────────────────────────────────────────────────

export function flipCard(blk: HTMLElement): void {
  blk.dataset.open = blk.dataset.open === "1" ? "0" : "1";
  settle(blk, shown(blk));
}

/** The next card or the one before, front up, and round again at the ends. */
export function stepCard(blk: HTMLElement, by: 1 | -1): void {
  const n = cardsOf(blk).length;
  blk.dataset.open = "0";
  settle(blk, (shown(blk) + by + n) % n);
}

// ── editing ────────────────────────────────────────────────────────────────

/** Put the caret at the end of a side, with its card the one that is open. */
function typeIn(face: HTMLElement): void {
  const card = face.closest<HTMLElement>(".fc-card")!;
  const blk = card.closest<HTMLElement>(DECK)!;
  if (!card.hasAttribute("data-on")) settle(blk, cardsOf(blk).indexOf(card));
  face.focus({ preventScroll: true });
  caretAtEnd(face);
  card.scrollIntoView?.({ block: "nearest" });
}

/** Open the deck to be written, with the caret in the side that was up. */
export function editDeck(blk: HTMLElement): void {
  const at = shown(blk);
  const side = blk.dataset.open === "1" ? 1 : 0;
  blk.dataset.editing = "1";
  blk.dataset.open = "0";
  settle(blk, at);
  typeIn(facesOf(cardsOf(blk)[Math.max(at, 0)])[side]);
}

/** Back to studying, on the card that was being written. */
export function finishDeck(blk: HTMLElement): void {
  const card = cardsOf(blk)[shown(blk)];
  delete blk.dataset.editing;
  dropBlank(blk);
  settle(blk, card?.isConnected ? cardsOf(blk).indexOf(card) : cardsOf(blk).length - 1);
  blk.querySelector<HTMLElement>('[data-act="fc-edit"]')?.focus({ preventScroll: true });
}

/** The card a button in the list is for. */
export function cardOfRow(button: Element): HTMLElement {
  const row = button.closest(".fc-item")!;
  return cardsOf(row.closest(DECK)!)[[...row.parentElement!.children].indexOf(row)];
}

/** Open the card that was picked in the list. */
export function pickCard(card: HTMLElement): void {
  typeIn(facesOf(card)[0]);
}

/** A new card at the end, or the blank one already there. */
export function addCard(blk: HTMLElement): void {
  let last = cardsOf(blk).at(-1);
  if (!last || !isBlank(last)) {
    const made = document.createElement("div");
    made.innerHTML = cardParts([["", ""]]);
    last = made.querySelector<HTMLElement>(".fc-card")!;
    bodyOf(blk).append(last);
    settle(blk, shown(blk));
  }
  typeIn(facesOf(last)[0]);
}

/** Give a deck its cards, and answer how to go back and forth between them and what it had. */
function changeCards(blk: HTMLElement, is: HTMLElement[]): { undo: () => void; redo: () => void } {
  const was = cardsOf(blk);
  const put = (cards: HTMLElement[]) => {
    bodyOf(blk).replaceChildren(...cards);
    settle(blk, shown(blk));
  };
  put(is);
  const then = (cards: HTMLElement[]) => () => {
    put(cards);
    // What had the focus may be gone; the next Ctrl+Z or Ctrl+Y is the note's.
    blk.closest<HTMLElement>("[data-notes]")?.focus({ preventScroll: true });
  };
  return { undo: then(was), redo: then(is) };
}

/** Take a card out. A deck keeps its last one. */
export function removeCard(card: HTMLElement): { undo: () => void; redo: () => void } | null {
  const blk = card.closest<HTMLElement>(DECK);
  const was = blk ? cardsOf(blk) : [];
  if (!blk || was.length < 2) return null;
  const at = was.indexOf(card);
  const is = was.filter(c => c !== card);
  const step = changeCards(blk, is);
  typeIn(facesOf(is[Math.max(at - 1, 0)])[at ? 1 : 0]);
  return step;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The Markdown a generated card is written in, as the note's own markup. */
function sideHTML(text: string): string {
  return text.trim().split(/(\$\$[^$]+\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|`[^`\n]+`)/).map((part, i) => {
    if (i % 2 === 0) {
      return esc(part).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^\w*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/\r?\n/g, "<br>");
    }
    if (part.startsWith("`")) return `<code>${esc(part.slice(1, -1))}</code>`;
    const tex = part.replace(/^(\$\$?|\\\()|(\$\$?|\\\))$/g, "").trim();
    return `<span class="imath" contenteditable="false" data-tex="${esc(tex)}"></span>`;
  }).join("");
}

const sameWords = (s: string | null) => (s ?? "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();

/** Put generated cards after the ones there are, leaving out a question the deck already asks. */
export function addMadeCards(
  blk: HTMLElement, made: { front: string; back: string }[],
): { count: number; undo: () => void; redo: () => void } {
  const kept = cardsOf(blk).filter(c => !isBlank(c));
  const asked = new Set(kept.map(c => sameWords(facesOf(c)[0].textContent)));
  const fresh = made.filter(c => {
    const words = sameWords(c.front);
    return c.front.trim() && c.back.trim() && !asked.has(words) && !!asked.add(words);
  });
  if (!fresh.length) return { count: 0, undo: () => {}, redo: () => {} };
  const holder = document.createElement("div");
  holder.innerHTML = cardParts(fresh.map(c => [sideHTML(c.front), sideHTML(c.back)]));
  return { count: fresh.length, ...changeCards(blk, [...kept, ...cardsOf(holder)]) };
}

/** After typing in a side: whether its prompt shows, and what the list calls its card. */
export function handleDeckInput(target: Element): void {
  const face = target.closest<HTMLElement>(".fc-face");
  if (!face) return;
  markEmpty(face, !hasContent(face));
  const name = face.closest(DECK)?.querySelector(".fc-item[data-on] .fc-pick span");
  if (name) name.textContent = nameOf(face.closest(".fc-card")!);
}

function tab(blk: HTMLElement, face: HTMLElement, back: boolean): boolean {
  const faces = facesOf(blk);
  const next = faces[faces.indexOf(face) + (back ? -1 : 1)];
  if (next) { typeIn(next); return true; }
  // Out of the deck, from its first side or from a last card left blank, so
  // that the keyboard is never held in it.
  if (back || isBlank(face.closest(".fc-card")!)) return false;
  addCard(blk);
  return true;
}

/** A key pressed while writing a card. True when it was taken. */
export function handleDeckKeyDown(
  target: Element, { key, shiftKey, mod }: { key: string; shiftKey: boolean; mod: boolean },
): boolean {
  const face = target.closest<HTMLElement>('.fc-face[contenteditable="true"]');
  const blk = face?.closest<HTMLElement>(DECK);
  if (!face || !blk) return false;
  if (mod) {
    if (key.toLowerCase() !== "a" || shiftKey) return false;
    // The browser would select the whole note, and the next letter replace it.
    window.getSelection()?.selectAllChildren(face);
    return true;
  }
  switch (key) {
    case "Tab": return tab(blk, face, shiftKey);
    case "Escape": finishDeck(blk); return true;
    // A new line in the side, where the browser would start a block.
    case "Enter": document.execCommand("insertLineBreak"); return true;
    case "Backspace": {
      const card = face.closest<HTMLElement>(".fc-card")!;
      return isBlank(card) && !!removeCard(card);
    }
    default: return false;
  }
}
