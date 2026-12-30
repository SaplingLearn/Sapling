// @vitest-environment jsdom
/**
 * The checklist button works on the lines the caret or selection is in, as
 * the bulleted and numbered buttons do (owner, 2026-12-28), and can be undone.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import { setList, type ListKind } from "./noteLists";

let ed: HTMLElement;
beforeEach(() => {
  ed = document.createElement("div");
  ed.setAttribute("data-notes", "");
  document.body.replaceChildren(ed);
});

/** The text node holding `text`. */
function textOf(text: string): Text {
  const walk = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent!.includes(text)) return n as Text;
  throw new Error(`no "${text}"`);
}
function run(html: string, from: string, kind: ListKind = "check", to = from) {
  ed.innerHTML = html;
  const [a, b] = [textOf(from), textOf(to)];
  const at = a.data.indexOf(from) + 1;
  getSelection()!.setBaseAndExtent(a, at, b, to === from ? at : b.length);
  return setList(ed, getSelection()!.getRangeAt(0), kind);
}
/** The lines as a student sees them: a box, a bullet, a number, or nothing. */
function seen(el: Element = ed, depth = 0): string[] {
  const words = (li: Element) => [...li.childNodes]
    .filter(n => !(n instanceof Element && n.matches(".box, ul, ol"))).map(n => n.textContent).join("").trim();
  return [...el.children].flatMap(c => {
    if (!c.matches("ul, ol")) return [words(c)];
    return [...c.children].flatMap(li => {
      const mark = c.matches(".check") ? (li.querySelector(":scope > .box") ? "[] " : "?? ") : c.tagName === "OL" ? "1. " : "- ";
      return ["  ".repeat(depth) + mark + words(li), ...[...li.children].filter(x => x.matches("ul, ol"))
        .flatMap(x => seen({ children: [x] } as unknown as Element, depth + 1))];
    });
  });
}
const caret = () => [getSelection()!.anchorNode!.textContent, getSelection()!.anchorOffset];

describe("the checklist button", () => {
  it("turns the line the caret is in into an item, caret and formatting kept", () => {
    run("<p>one</p><p>buy <b>milk</b> today</p><p>three</p>", "milk");
    expect(seen()).toEqual(["one", "[] buy milk today", "three"]);
    expect(ed.querySelector("li > span:last-child")!.innerHTML).toBe("buy <b>milk</b> today");
    expect(ed.querySelector("li")!.dataset.done).toBe("0");
    expect(caret()).toEqual(["milk", 1]);
  });

  it("gives the line back when pressed again", () => {
    run("<p>one</p><p>two</p>", "two");
    setList(ed, getSelection()!.getRangeAt(0), "check");
    expect(ed.innerHTML).toBe("<p>one</p><p>two</p>");
    expect(caret()).toEqual(["two", 1]);
  });

  it("takes every line selected, headings and quotes too", () => {
    run("<h2>a1</h2><p>b1</p><blockquote>c1</blockquote><p>d1</p>", "a1", "check", "c1");
    expect(seen()).toEqual(["[] a1", "[] b1", "[] c1", "d1"]);
    expect(ed.querySelectorAll("ul")).toHaveLength(1);
  });

  it("does not take the line a triple click ends at the start of", () => {
    ed.innerHTML = "<p>one</p><p>two</p>";
    getSelection()!.setBaseAndExtent(textOf("one"), 0, ed.children[1], 0);
    setList(ed, getSelection()!.getRangeAt(0), "check");
    expect(seen()).toEqual(["[] one", "two"]);
  });

  it("works on an empty line, and in an empty note", () => {
    ed.innerHTML = "<p>one</p><p><br></p>";
    getSelection()!.collapse(ed.children[1], 0);
    setList(ed, getSelection()!.getRangeAt(0), "check");
    expect(seen()).toEqual(["one", "[] "]);
    expect((getSelection()!.anchorNode as Element).matches("li > span:not(.box)")).toBe(true);
    ed.innerHTML = "";
    getSelection()!.collapse(ed, 0);
    setList(ed, getSelection()!.getRangeAt(0), "check");
    expect(seen()).toEqual(["[] "]);
  });

  it("joins the checklist above or below it, keeping what is ticked", () => {
    const list = (t: string, done: number) => `<ul class="check"><li data-done="${done}"><span class="box">✓</span><span>${t}</span></li></ul>`;
    run(`${list("a1", 1)}<p>b1</p>${list("c1", 1)}`, "b1");
    expect(seen()).toEqual(["[] a1", "[] b1", "[] c1"]);
    expect(ed.querySelectorAll("ul")).toHaveLength(1);
    expect([...ed.querySelectorAll("li")].map(li => li.dataset.done)).toEqual(["1", "0", "1"]);
  });

  it("changes one bullet or number among several, and what is under it", () => {
    run("<ol><li>a1</li><li>b1<ul><li>sub</li></ul></li><li>c1</li></ol>", "b1");
    expect(seen()).toEqual(["1. a1", "[] b1", "  [] sub", "1. c1"]);
  });

  it("brings a nested item out as a line, with nothing lost or reordered", () => {
    run("<p>a1</p><p>b1</p><p>c1</p>", "a1", "check", "c1");
    const [, b, c] = ed.querySelectorAll("li");
    const sub = document.createElement("ul");
    sub.className = "check";
    ed.querySelector("li")!.append(sub);
    sub.append(b, c);
    getSelection()!.collapse(textOf("b1"), 0);
    setList(ed, getSelection()!.getRangeAt(0), "check");
    expect(seen()).toEqual(["[] a1", "b1", "[] c1"]);
  });

  it("wraps words that are in no line yet, in a note or a table cell", () => {
    run("loose <b>words</b>", "words");
    expect(seen()).toEqual(["[] loose words"]);
    run("<table><tbody><tr><td>cell</td><td>other</td></tr></tbody></table>", "cell");
    expect(ed.querySelector("td ul.check li > span:last-child")!.textContent).toBe("cell");
  });

  it("leaves alone what is not a line", () => {
    const html = `<p>x</p>${BLOCKS.card("front words", "back")}`;
    expect(run(html, "front words")).toBeNull();
  });
});

describe("the bulleted and numbered buttons on a checklist", () => {
  it.each([["ul", "- "], ["ol", "1. "]] as const)("turn its item into %s", (kind, mark) => {
    run("<p>a1</p><p>b1</p>", "a1", "check", "b1");
    getSelection()!.collapse(textOf("b1"), 1);
    setList(ed, getSelection()!.getRangeAt(0), kind);
    expect(seen()).toEqual(["[] a1", `${mark}b1`]);
    expect(ed.lastElementChild!.innerHTML).toBe("<li>b1</li>");
    expect(caret()).toEqual(["b1", 1]);
  });

  it("keep a line beside a checklist out of it, which the browser would not", () => {
    const list = '<ul class="check"><li data-done="1"><span class="box">✓</span><span>done</span></li></ul>';
    run(`${list}<p>two</p>`, "two", "ul");
    expect(seen()).toEqual(["[] done", "- two"]);
    run(`<ol><li>two</li></ol>${list}`, "two", "ul");
    expect(seen()).toEqual(["- two", "[] done"]);
    expect(run(`${list}<ul><li>two</li></ul>`, "two", "ul"), "taking bullets away is the browser's").toBeNull();
  });

  it("are the browser's own anywhere else", () => {
    expect(run("<p>one</p>", "one", "ul")).toBeNull();
    expect(run("<ul><li>one</li></ul>", "one", "ol")).toBeNull();
  });
});

describe("undo and redo", () => {
  it.each([
    ["a line", "<p>one</p><p>two</p><p>three</p>", "two"],
    ["a line between lists", "<ul><li>zero</li></ul><p>two</p><ul class=\"check\"><li data-done=\"1\"><span class=\"box\">✓</span><span>z</span></li></ul>", "two"],
    ["a bullet", "<p>x</p><ul><li>one</li><li>two<ul><li>sub</li></ul></li></ul>", "two"],
  ])("put %s back, and the caret", (_n, html, at) => {
    const change = run(html, at)!;
    const after = ed.innerHTML;
    expect(change.before).toBe(html);
    for (let i = 0; i < 2; i++) {
      change.undo();
      expect(ed.innerHTML).toBe(html);
      expect(caret()).toEqual([at, 1]);
      change.redo();
      expect(ed.innerHTML).toBe(after);
      expect(caret()).toEqual([at, 1]);
    }
  });
});
