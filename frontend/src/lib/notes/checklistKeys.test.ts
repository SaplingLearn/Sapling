// @vitest-environment jsdom
/**
 * The pure DOM mutations behind checklist keyboard behaviour. None of these
 * touch `document.execCommand` (jsdom has none, CLAUDE.md) — the native
 * Enter-split the browser does for free is verified only in the browser
 * journey, not here.
 */
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import {
  caretAtStart, currentChecklistItem, exitChecklist, handleChecklistInput,
  handleChecklistKeyDown, isEmptyChecklistItem, nestChecklistItem,
  normalizeChecklist, startChecklistFromShortcut, unnestChecklistItem,
} from "./checklistKeys";

function editorWith(html: string): HTMLElement {
  const ed = document.createElement("div");
  ed.setAttribute("data-notes", "");
  ed.innerHTML = html;
  document.body.appendChild(ed);
  return ed;
}

/** Place the caret inside `node` at `offset`, so `currentChecklistItem`
 *  and friends can read it off `window.getSelection()`. */
function placeCaret(node: Node, offset = 0) {
  const sel = window.getSelection()!;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

describe("isEmptyChecklistItem", () => {
  it("ignores the checkbox glyph and counts only the item's own text", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li")!;
    expect(isEmptyChecklistItem(li)).toBe(true);
    li.querySelector("span:last-child")!.textContent = "not empty";
    expect(isEmptyChecklistItem(li)).toBe(false);
  });
});

describe("normalizeChecklist", () => {
  it("gives a boxless <li> (a native Enter-split clone) its checkbox back, unticked", () => {
    const ed = editorWith(
      '<ul class="check"><li data-done="1"><span class="box" contenteditable="false" '
      + 'data-act="check">✓</span><span>first</span></li>'
      // What Chrome actually leaves behind: the new item inherits data-done
      // from the item it split off, but not the box span.
      + '<li data-done="1"><span>second</span></li></ul>',
    );
    const ul = ed.querySelector("ul.check") as HTMLUListElement;
    normalizeChecklist(ul);
    const items = ul.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0].getAttribute("data-done")).toBe("1");
    expect(items[1].getAttribute("data-done")).toBe("0");
    expect(items[1].querySelector(".box")).toBeTruthy();
    expect(items[1].textContent).toContain("second");
  });

  it("leaves an item that already has its box alone", () => {
    const ed = editorWith(BLOCKS.check());
    const ul = ed.querySelector("ul.check") as HTMLUListElement;
    const before = ul.innerHTML;
    normalizeChecklist(ul);
    expect(ul.innerHTML).toBe(before);
  });
});

describe("exitChecklist", () => {
  it("removes the empty item and leaves a paragraph after the list", () => {
    const ed = editorWith(
      '<ul class="check"><li data-done="0"><span class="box">✓</span><span>keep</span></li>'
      + '<li data-done="0"><span class="box">✓</span><span><br></span></li></ul><p>after</p>',
    );
    const ul = ed.querySelector("ul.check") as HTMLUListElement;
    const emptyLi = ul.querySelectorAll("li")[1];
    const p = exitChecklist(emptyLi);
    expect(ul.querySelectorAll("li")).toHaveLength(1);
    expect(p.tagName).toBe("P");
    expect(p.previousElementSibling).toBe(ul);
    expect(p.nextElementSibling?.textContent).toBe("after");
  });

  it("removes the whole list when its last item exits", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li")!;
    exitChecklist(li);
    expect(ed.querySelector("ul.check")).toBeNull();
    expect(ed.querySelector("p")).toBeTruthy();
  });

  it("drops a nested item's exit paragraph after the OUTERMOST list, not the nested one", () => {
    const ed = editorWith(
      '<ul class="check"><li data-done="0"><span class="box">✓</span><span>top</span>'
      + '<ul class="check"><li data-done="0"><span class="box">✓</span><span><br></span></li></ul>'
      + '</li></ul>',
    );
    const outer = ed.querySelector("ul.check") as HTMLUListElement;
    const nestedLi = ed.querySelectorAll("li")[1];
    const p = exitChecklist(nestedLi);
    expect(p.previousElementSibling).toBe(outer);
  });
});

describe("nestChecklistItem / unnestChecklistItem", () => {
  it("nests an item under the one above it, and un-nests it back", () => {
    const ed = editorWith(
      '<ul class="check"><li data-done="0"><span class="box">✓</span><span>first</span></li>'
      + '<li data-done="0"><span class="box">✓</span><span>second</span></li></ul>',
    );
    const outer = ed.querySelector("ul.check") as HTMLUListElement;
    const second = outer.querySelectorAll(":scope > li")[1] as HTMLLIElement;

    expect(nestChecklistItem(second)).toBe(true);
    const nested = outer.querySelector("li ul.check") as HTMLUListElement;
    expect(nested).toBeTruthy();
    expect(nested.querySelector("li")?.textContent).toContain("second");
    expect(outer.querySelectorAll(":scope > li")).toHaveLength(1);

    const nestedLi = nested.querySelector("li") as HTMLLIElement;
    expect(unnestChecklistItem(nestedLi)).toBe(true);
    expect(outer.querySelectorAll(":scope > li")).toHaveLength(2);
    expect(outer.querySelector("ul.check")).toBeNull();
  });

  it("does nothing for the first item in a list (nothing to nest under)", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li") as HTMLLIElement;
    expect(nestChecklistItem(li)).toBe(false);
  });

  it("does nothing for an item already at the top level", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li") as HTMLLIElement;
    expect(unnestChecklistItem(li)).toBe(false);
  });
});

describe("currentChecklistItem / handleChecklistKeyDown", () => {
  it("finds the item the caret is in, and nothing when it isn't in one", () => {
    const ed = editorWith(`${BLOCKS.check()}<p>text</p>`);
    const li = ed.querySelector("li")!;
    placeCaret(li.querySelector("span:last-child")!, 0);
    expect(currentChecklistItem()).toBe(li);

    placeCaret(ed.querySelector("p")!, 0);
    expect(currentChecklistItem()).toBeNull();
  });

  it("Tab is always handled once the caret is in a checklist, even with nothing to nest under", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li")!;
    placeCaret(li.querySelector("span:last-child")!, 0);
    expect(handleChecklistKeyDown("Tab", false)).toBe(true);
  });

  it("Enter on a non-empty item is left to the browser", () => {
    const ed = editorWith(BLOCKS.check());
    const li = ed.querySelector("li")!;
    li.querySelector("span:last-child")!.textContent = "something";
    placeCaret(li.querySelector("span:last-child")!, 0);
    expect(handleChecklistKeyDown("Enter", false)).toBe(false);
  });

  it("Enter and Backspace on an empty item both exit the list", () => {
    for (const key of ["Enter", "Backspace"]) {
      const ed = editorWith(BLOCKS.check());
      const li = ed.querySelector("li")!;
      placeCaret(li.querySelector("span:last-child")!, 0);
      expect(handleChecklistKeyDown(key, false)).toBe(true);
      expect(ed.querySelector("ul.check")).toBeNull();
      expect(ed.querySelector("p")).toBeTruthy();
    }
  });

  it("does nothing outside a checklist", () => {
    const ed = editorWith("<p>plain text</p>");
    placeCaret(ed.querySelector("p")!, 0);
    expect(handleChecklistKeyDown("Enter", false)).toBe(false);
  });
});

describe("startChecklistFromShortcut / handleChecklistInput", () => {
  it("turns '[]' or '[ ]' plus a space into a fresh checklist", () => {
    for (const text of ["[] ", "[ ] ", "[] ", "[ ] "]) {
      const ed = editorWith(`<p>${text}</p>`);
      const p = ed.querySelector("p")!;
      const ul = startChecklistFromShortcut(p);
      expect(ul, text).toBeTruthy();
      expect(ul!.querySelectorAll("li")).toHaveLength(1);
      expect(ed.querySelector("p")).toBeNull();
    }
  });

  it("ignores a paragraph that doesn't match, or isn't a <p>", () => {
    const ed = editorWith("<p>[] not quite</p>");
    expect(startChecklistFromShortcut(ed.querySelector("p")!)).toBeNull();
    expect(startChecklistFromShortcut(ed)).toBeNull();
  });

  it("handleChecklistInput wires the shortcut up through the live selection", () => {
    const ed = editorWith("<p>[] </p>");
    const p = ed.querySelector("p")!;
    placeCaret(p.firstChild!, p.firstChild!.textContent!.length);
    handleChecklistInput();
    expect(ed.querySelector("ul.check")).toBeTruthy();
    expect(ed.querySelector("p")).toBeNull();
  });

  it("handleChecklistInput normalises a checklist the caret is in", () => {
    const ed = editorWith(
      '<ul class="check"><li data-done="1"><span class="box">✓</span><span>first</span></li>'
      + '<li data-done="1"><span>second</span></li></ul>',
    );
    const second = ed.querySelectorAll("li")[1];
    placeCaret(second.querySelector("span")!, 0);
    handleChecklistInput();
    expect(second.querySelector(".box")).toBeTruthy();
    expect(second.getAttribute("data-done")).toBe("0");
  });
});

describe("caretAtStart", () => {
  it("collapses the selection to the start of the element", () => {
    const ed = editorWith("<p>hello</p>");
    const p = ed.querySelector("p")!;
    caretAtStart(p);
    const sel = window.getSelection()!;
    expect(sel.getRangeAt(0).collapsed).toBe(true);
    expect(sel.getRangeAt(0).startOffset).toBe(0);
  });
});
