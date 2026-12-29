// @vitest-environment jsdom
/** Two blocks to a row: made, resized, emptied, and taken back. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import {
  arrangement, backspaceInHalf, blockAt, dropAt, holderOf, placeBlock, removeBlock, setSplit, tidyRows, typeBeside, unwrap,
} from "./columns";
import { exportMarkdown } from "./export";
import { safeNotes } from "./sanitize";

let ed: HTMLElement;
beforeEach(() => {
  ed = document.createElement("div");
  ed.setAttribute("data-notes", "");
  ed.contentEditable = "true";
  document.body.append(ed);
});
afterEach(() => { ed.remove(); });

const start = (html: string) => { ed.innerHTML = html; };
const el = (sel: string) => ed.querySelector<HTMLElement>(sel)!;
/** The page as words: `[left|right]` for a row, one entry to a block. */
const shape = () => [...ed.children].map(c => (c.matches(".cols")
  ? `[${[...c.children].map(h => [...h.children].map(b => b.textContent).join("+")).join("|")}]` : c.textContent));
const caretIn = (node: Node, at = 0) => window.getSelection()!.collapse(node, at);

describe("putting blocks side by side", () => {
  it("shares a row, on the side it was dropped", () => {
    start("<p id=a>a</p><p id=b>b</p><p id=c>c</p>");
    placeBlock(ed, el("#c"), { target: el("#a"), where: "right" });
    expect(shape()).toEqual(["[a|c]", "b"]);
    placeBlock(ed, el("#b"), { target: el("#a"), where: "above" });
    // A row is never the last thing on the page: there is a line to type on.
    expect(shape()).toEqual(["[b+a|c]", ""]);
  });

  it("gives the space back when a half is dragged empty, blank lines and all", () => {
    start("<p id=a>a</p><p id=b>b</p><p id=c>c</p>");
    placeBlock(ed, el("#a"), { target: el("#b"), where: "left" });
    el("#a").after(document.createElement("p"));
    placeBlock(ed, el("#a"), { target: el("#c"), where: "below" });
    expect(shape()).toEqual(["b", "c", "a"]);
  });

  it("opens a blank half to type in, on either side", () => {
    start("<p id=a>a</p><p>z</p>");
    typeBeside(ed, el("#a"), "left");
    expect(shape()).toEqual(["[|a]", "z"]);
    expect(holderOf(ed, window.getSelection()!.anchorNode)).toBe(el(".col"));
  });

  it("removes a block with its half, and goes back to full width when asked", () => {
    start("<p id=a>a</p><p id=b>b</p><p>z</p>");
    placeBlock(ed, el("#b"), { target: el("#a"), where: "right" });
    unwrap(el(".cols"));
    expect(shape()).toEqual(["a", "b", "z"]);
    placeBlock(ed, el("#b"), { target: el("#a"), where: "right" });
    removeBlock(ed, el("#a"));
    expect(shape()).toEqual(["b", "z"]);
  });

  it("mends a row the browser took a half of", () => {
    start('<div class="cols"><div class="col"><p>a</p></div></div><p>z</p>');
    tidyRows(ed);
    expect(shape()).toEqual(["a", "z"]);
  });

  it("keeps the split readable, and settles on the middle", () => {
    start("<p id=a>a</p><p id=b>b</p>");
    placeBlock(ed, el("#b"), { target: el("#a"), where: "right" });
    const row = el(".cols");
    const styles = [70, 5, 99, 51.8].map(at => { setSplit(row, at); return row.getAttribute("style"); });
    expect(styles).toEqual(["--at: 70", "--at: 25", "--at: 75", null]);
  });

  it("goes back and forth exactly, with the same nodes", () => {
    start("<p id=a>a</p><p id=b>b</p><p>z</p>");
    const [was, a] = [ed.innerHTML, el("#a")];
    const undo = arrangement(ed);
    placeBlock(ed, a, { target: el("#b"), where: "right" });
    setSplit(el(".cols"), 70);
    const [is, redo] = [ed.innerHTML, arrangement(ed)];
    undo();
    expect(ed.innerHTML).toBe(was);
    redo();
    expect(ed.innerHTML).toBe(is);
    expect(el("#a")).toBe(a);
  });

  it("survives a save, and is exported one half after the other", () => {
    start(`${BLOCKS.math("x^2")}<p id=b>words</p>`);
    placeBlock(ed, el("#b"), { target: el(".math"), where: "right" });
    setSplit(el(".cols"), 40);
    const holder = document.createElement("div");
    holder.append(safeNotes(ed.innerHTML));
    expect(holder.innerHTML).toBe(ed.innerHTML);
    expect(exportMarkdown(ed, "T")).toBe("# T\n\n$$\nx^2\n$$\n\nwords\n");
  });
});

describe("Backspace at the start of a half", () => {
  const change = (run: () => void) => run();

  it("closes a blank one", () => {
    start("<p id=a>a</p><p>z</p>");
    typeBeside(ed, el("#a"), "right");
    expect(backspaceInHalf(ed, change)).toBe(true);
    expect(shape()).toEqual(["a", "z"]);
    expect(blockAt(ed, window.getSelection()!.anchorNode)).toBe(el("#a"));
  });

  it("goes to the line before from the left half, and a held key stops at a blank one", () => {
    start(`<p id=y>y</p>${BLOCKS.math("x")}<p id=z>z</p>`);
    typeBeside(ed, el(".math"), "left");
    expect(backspaceInHalf(ed, change, true)).toBe(true);
    expect(el(".cols")).toBeTruthy();
    expect(backspaceInHalf(ed, change)).toBe(true);
    expect(el(".cols")).toBeNull();
    expect(blockAt(ed, window.getSelection()!.anchorNode)).toBe(el("#y"));
  });

  it("does not pull words into the other half, and leaves other keys to the browser", () => {
    start("<p id=a>a</p><p id=b>bc</p><p id=z>z</p>");
    placeBlock(ed, el("#b"), { target: el("#a"), where: "right" });
    caretIn(el("#b").firstChild!);
    expect(backspaceInHalf(ed, change)).toBe(true);
    expect(shape()).toEqual(["[a|bc]", "z"]);
    caretIn(el("#b").firstChild!, 1);
    expect(backspaceInHalf(ed, change)).toBe(false);
    caretIn(el("#z").firstChild!);
    expect(backspaceInHalf(ed, change)).toBe(false);
  });
});

describe("where a drag lands", () => {
  const at = (node: HTMLElement, left: number, top: number, width: number, height: number) => {
    node.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
  };
  const says = (x: number, y: number) => {
    const d = dropAt(ed, el("#c"), x, y);
    return d && `${d.where} ${d.target.id}`;
  };

  it("is beside a block near its ends, and above or below it between them", () => {
    start("<p id=a>a</p><p id=b>b</p><p id=c>c</p>");
    [["#a", 0], ["#b", 100], ["#c", 200]].forEach(([s, y]) => at(el(s as string), 0, y as number, 400, 80));
    expect([says(20, 40), says(390, 40), says(200, 10), says(200, 70)]).toEqual(["left a", "right a", "above a", "below a"]);
    // Out in the margin still means beside; next to itself is no move at all.
    expect([says(-40, 140), says(200, 170), says(200, 240)]).toEqual(["left b", null, null]);
  });

  it("takes no third block, and none beside a dividing line", () => {
    start("<p id=a>a</p><p id=b>b</p><hr id=h><p id=c>c</p>");
    placeBlock(ed, el("#b"), { target: el("#a"), where: "right" });
    at(el(".cols"), 0, 0, 400, 80);
    [...ed.querySelectorAll<HTMLElement>(".col")].forEach((c, i) => at(c, i * 220, 0, 180, 80));
    at(el("#a"), 0, 0, 180, 80);
    at(el("#b"), 220, 0, 180, 80);
    at(el("#h"), 0, 100, 400, 10);
    at(el("#c"), 0, 200, 400, 80);
    expect([says(5, 10), says(395, 70), says(5, 101)]).toEqual(["above a", "below b", "above h"]);
  });
});
