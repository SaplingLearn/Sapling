// @vitest-environment jsdom
/** Flashcards: studied a card at a time, and written as rows. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BLOCKS, cardParts } from "./blocks";
import { notesHtml } from "./codeEditors";
import {
  DECK, addCard, addMadeCards, cardOfRow, editDeck, finishDeck, flipCard, handleDeckInput, handleDeckKeyDown, loadDecks, pickCard, removeCard, setDeckBusy, stepCard,
} from "./decks";
import { exportHTML, exportMarkdown } from "./export";
import { safeNotes } from "./sanitize";

let ed: HTMLElement;
const TWO: [string, string][] = [["cat", "gato"], ["dog", "perro"]];
const deckHTML = (cards: [string, string][]) =>
  `<div class="blk" data-blk="card" data-open="0">${cardParts(cards)}</div>`;

function open(html: string): HTMLElement {
  ed.replaceChildren(safeNotes(html));
  loadDecks(ed);
  return ed.querySelector<HTMLElement>(DECK)!;
}
const words = (root: Element = ed) => [...root.querySelectorAll(".fc-card")]
  .map(c => [...c.querySelectorAll(".fc-face")].map(f => f.textContent).join("|"));
const up = () => ed.querySelector(".fc-card[data-on] .fc-face:not([aria-hidden])")?.textContent;
const count = () => ed.querySelector(".fc-at")!.textContent;
const face = (n: number) => ed.querySelectorAll<HTMLElement>(".fc-face")[n];
const press = (key: string, shiftKey = false) =>
  handleDeckKeyDown(document.activeElement!, { key, shiftKey, mod: false });
function type(n: number, text: string) {
  face(n).textContent = text;
  handleDeckInput(face(n));
}

beforeEach(() => {
  ed = document.createElement("div");
  ed.setAttribute("data-notes", "");
  ed.tabIndex = 0;
  document.body.append(ed);
});
afterEach(() => { ed.remove(); });

describe("studying a deck", () => {
  it("turns a card over, and steps to the next one front up, round again at the end", () => {
    const deck = open(deckHTML(TWO));
    expect([up(), count()]).toEqual(["cat", "Card 1 of 2"]);
    flipCard(deck);
    expect(up()).toBe("gato");
    stepCard(deck, 1);
    expect([up(), count()]).toEqual(["dog", "Card 2 of 2"]);
    stepCard(deck, 1);
    expect(up()).toBe("cat");
    stepCard(deck, -1);
    expect(up()).toBe("dog");
  });

  it("saves the same note whichever card is up", () => {
    const deck = open(deckHTML(TWO));
    const saved = notesHtml(ed);
    expect(saved).toBe(deckHTML(TWO));
    stepCard(deck, 1);
    flipCard(deck);
    expect(notesHtml(ed)).toBe(saved);
    editDeck(deck);
    expect(notesHtml(ed)).toBe(saved);
  });
});

describe("writing a deck", () => {
  it("opens every side to be typed in, starting in the one that was up", () => {
    const deck = open(deckHTML(TWO));
    stepCard(deck, 1);
    flipCard(deck);
    editDeck(deck);
    expect(document.activeElement).toBe(face(3));
    expect([...ed.querySelectorAll('[contenteditable="true"]')].map(f => f.getAttribute("aria-label")))
      .toEqual(["Front of card 1", "Back of card 1", "Front of card 2", "Back of card 2"]);
    face(3).textContent = "el perro";
    finishDeck(deck);
    expect(ed.querySelector('[contenteditable="true"]')).toBeNull();
    expect([up(), count()]).toEqual(["dog", "Card 2 of 2"]);
    expect(words()).toEqual(["cat|gato", "dog|el perro"]);
  });

  it("goes from side to side with Tab, and on to a new card", () => {
    editDeck(open(BLOCKS.card()));
    type(0, "cat");
    expect(press("Tab")).toBe(true);
    type(1, "gato");
    expect(press("Tab")).toBe(true);
    expect(document.activeElement).toBe(face(2));
    expect(face(2).dataset.empty).toBe("1");
    // A blank last card lets the keyboard out, and so does the first side.
    face(3).focus();
    expect(press("Tab")).toBe(false);
    expect(press("Tab", true)).toBe(true);
    face(0).focus();
    expect(press("Tab", true)).toBe(false);
    expect(notesHtml(ed)).toContain("Card 1 of 1");
  });

  it("adds one blank card at a time, and leaves it out if nothing is written", () => {
    const deck = open(deckHTML(TWO));
    editDeck(deck);
    addCard(deck);
    addCard(deck);
    expect(words()).toHaveLength(3);
    expect(press("Escape")).toBe(true);
    expect(words()).toEqual(["cat|gato", "dog|perro"]);
  });

  it("takes a card out, puts it back, and never takes the last one", () => {
    const deck = open(deckHTML(TWO));
    editDeck(deck);
    const step = removeCard(ed.querySelector<HTMLElement>(".fc-card")!)!;
    expect(words()).toEqual(["dog|perro"]);
    finishDeck(deck);
    step.undo();
    expect(words()).toEqual(["cat|gato", "dog|perro"]);
    expect(ed.querySelector('[contenteditable="true"]')).toBeNull();
    step.redo();
    expect(removeCard(ed.querySelector<HTMLElement>(".fc-card")!)).toBeNull();
  });

  it("lists the cards beside the one that is open, and only while editing", () => {
    const deck = open(deckHTML(TWO));
    const rows = () => [...ed.querySelectorAll(".fc-pick")].map(r => (r.hasAttribute("aria-current") ? "> " : "") + r.textContent);
    expect(rows()).toEqual([]);
    editDeck(deck);
    expect(rows()).toEqual(["> 1 cat", "2 dog"]);
    pickCard(cardOfRow(ed.querySelectorAll(".fc-pick")[1]));
    expect(document.activeElement).toBe(face(2));
    type(2, "hound");
    addCard(deck);
    expect(rows()).toEqual(["1 cat", "2 hound", "> 3 New card"]);
    finishDeck(deck);
    expect([rows(), up()]).toEqual([[], "hound"]);
  });

  it("Ctrl+A selects the side it is pressed in, not the note", () => {
    editDeck(open(`<p>before</p>${deckHTML(TWO)}`));
    face(1).focus();
    expect(handleDeckKeyDown(face(1), { key: "a", shiftKey: false, mod: true })).toBe(true);
    expect(getSelection()!.toString()).toBe("gato");
    expect(handleDeckKeyDown(face(1), { key: "z", shiftKey: false, mod: true })).toBe(false);
  });

  it("Backspace takes out a blank card, and Enter is a new line", () => {
    const deck = open(deckHTML(TWO));
    editDeck(deck);
    expect(press("Backspace")).toBe(false);
    addCard(deck);
    expect(press("Backspace")).toBe(true);
    expect(document.activeElement).toBe(face(3));
    document.execCommand = vi.fn(() => true);
    expect(press("Enter")).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("insertLineBreak");
  });
});

describe("generated cards", () => {
  it("go after the ones there are, in the note's own markup, and come out again", () => {
    const deck = open(deckHTML([["cat", "gato"]]));
    editDeck(deck);
    addCard(deck);
    const made = addMadeCards(deck, [
      { front: "Cat?", back: "asked already" }, { front: "no answer", back: " " },
      { front: "What is **det** <A>?", back: "It is $ad - bc$,\nand `x`" },
    ]);
    expect(made.count).toBe(1);
    expect(words()).toHaveLength(2);
    expect(face(2).innerHTML).toBe("What is <strong>det</strong> &lt;A&gt;?");
    expect(face(3).innerHTML).toBe('It is <span class="imath" contenteditable="false" data-tex="ad - bc"></span>,<br>and <code>x</code>');
    expect(face(3).getAttribute("contenteditable")).toBe("true");
    made.undo();
    expect(words()).toEqual(["cat|gato", "|"]);
    expect(addMadeCards(deck, []).count).toBe(0);
  });

  it("are waited for on the page, never in the saved note", () => {
    const deck = open(deckHTML(TWO));
    setDeckBusy(deck, true);
    expect(deck.textContent).toContain("Generating…");
    expect(notesHtml(ed)).toBe(deckHTML(TWO));
  });
});

describe("a card saved before there were decks", () => {
  const old = (body: string) => '<div class="blk" data-blk="card" data-open="1"><button class="blk-handle">×</button>'
    + `<div class="blk-body">${body}</div>`
    + '<div class="tbl-bar" contenteditable="false"><button class="sbtn" data-act="open">Flip Card</button></div></div>';

  it("becomes a deck of one, every word kept", () => {
    open(old('<div class="fc-face fc-front">det<b>(A)</b></div><div class="fc-face fc-front">more</div>'
      + '<div class="fc-face fc-back">area</div>loose'));
    expect(words()).toEqual(["det(A)more|arealoose"]);
    expect(face(0).innerHTML).toBe("det<b>(A)</b><br>more");
    const saved = notesHtml(ed);
    open(saved);
    expect(notesHtml(ed)).toBe(saved);
  });

  it("loses the words it came with", () => {
    open(old('<div class="fc-face fc-front">Front</div><div class="fc-face fc-back">Back</div>'));
    expect(words()).toEqual(["|"]);
    // On a card of a deck they are what the student wrote.
    open(deckHTML([["Front", "Back"]]));
    expect(words()).toEqual(["Front|Back"]);
  });
});

describe("a deck, exported", () => {
  it("is a table of every card in Markdown, and all of them in the page", () => {
    open(deckHTML([["a|b", "one<br>two"], ["dog", "perro"]]));
    expect(exportMarkdown(ed, "T")).toContain("| Front | Back |\n| --- | --- |\n| a\\|b | one two |\n| dog | perro |");
    const html = exportHTML(ed, "T", "");
    expect(html).toContain("perro");
    expect(html).not.toMatch(/<button|Add card|1 of 2/);
  });
});
