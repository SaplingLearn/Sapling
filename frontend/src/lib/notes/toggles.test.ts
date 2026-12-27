// @vitest-environment jsdom
/**
 * Toggles and practice questions: what each key does, and what becomes of the
 * ones already saved. Lines the browser itself splits are checked in the app.
 */
import { afterEach, describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import { exportHTML, exportMarkdown } from "./export";
import { normalizeLegacyBlocks } from "./legacyBlocks";
import { handleToggleInput, handleToggleKeyDown, setToggleOpen } from "./toggles";

/** An editor holding this markup, as the notes page loads it. */
function editor(html: string, load = false): HTMLElement {
  const ed = document.createElement("div");
  ed.setAttribute("data-notes", "");
  ed.innerHTML = html;
  document.body.replaceChildren(ed);
  if (load) normalizeLegacyBlocks(ed);
  return ed;
}

function caret(el: Element, at: "start" | "end" | number): void {
  const r = document.createRange();
  if (typeof at === "number") r.setStart(el.firstChild!, at);
  else { r.selectNodeContents(el); r.collapse(at === "start"); }
  const sel = getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
}

/** The element the caret is in. */
function caretEl(): Element | null {
  const n = getSelection()!.anchorNode;
  return n instanceof Element ? n : n?.parentElement ?? null;
}

const press = (key: string, mods: { shift?: boolean; mod?: boolean } = {}) =>
  handleToggleKeyDown({ key, shiftKey: !!mods.shift, mod: !!mods.mod });
const q = (ed: Element, s: string) => ed.querySelector(s) as HTMLElement;
const lines = (ed: Element) => [...q(ed, ".tg-body").children].map(c => c.textContent);
const open = (ed: Element) => q(ed, ".blk").dataset.open;

afterEach(() => document.body.replaceChildren());

describe("a new one", () => {
  it.each([["toggle", BLOCKS.toggle()], ["qa", BLOCKS.qa()]])("%s is open, and has no text to delete", (_k, html) => {
    const ed = editor(html);
    expect(open(ed)).toBe("1");
    expect(q(ed, ".blk").textContent).toBe("×");
    expect(q(ed, ".tg-title").dataset.empty).toBe("1");
    expect(q(ed, ".tg-body").dataset.empty).toBe("1");
  });

  it("drops its prompts as each part is written, and brings them back", () => {
    const ed = editor(BLOCKS.qa());
    q(ed, ".tg-title").textContent = "Why?";
    caret(q(ed, ".tg-title"), "end");
    handleToggleInput();
    expect(q(ed, ".tg-title").dataset.empty).toBeUndefined();
    expect(q(ed, ".tg-body").dataset.empty).toBe("1");
    q(ed, ".tg-title").innerHTML = "<br>";
    caret(q(ed, ".tg-title"), "start");
    handleToggleInput();
    expect(q(ed, ".tg-title").dataset.empty).toBe("1");
  });

  it("an equation on its own is not empty", () => {
    const ed = editor(BLOCKS.qa("Q", '<span class="imath" data-tex="x"></span>'), true);
    expect(q(ed, ".tg-body").dataset.empty).toBeUndefined();
  });

  it("is made by > and a space on an empty line", () => {
    const ed = editor("<p>&gt; </p>");
    caret(q(ed, "p"), "end");
    handleToggleInput();
    expect(q(ed, '.blk[data-blk="toggle"]')).toBeTruthy();
    expect(caretEl()?.className).toBe("tg-title");
    expect(ed.lastElementChild?.tagName).toBe("P");
  });

  it("can be made inside another, but not from > in a sentence", () => {
    const ed = editor(BLOCKS.toggle("Outer", "&gt; "));
    caret(q(ed, ".tg-body p"), "end");
    handleToggleInput();
    expect(q(ed, ".tg-body .blk .tg-title")).toBeTruthy();
    const other = editor("<p>5 &gt; 3</p>");
    caret(q(other, "p"), "end");
    handleToggleInput();
    expect(other.innerHTML).toBe("<p>5 &gt; 3</p>");
  });
});

describe("Enter", () => {
  it("goes from the title to the first line, opening it", () => {
    const ed = editor(BLOCKS.qa("Why?"));
    setToggleOpen(q(ed, ".blk"), false);
    caret(q(ed, ".tg-title"), "end");
    expect(press("Enter")).toBe(true);
    expect(open(ed)).toBe("1");
    expect(ed.querySelectorAll(".tg-title")).toHaveLength(1);
    expect(lines(ed)).toEqual([""]);
    expect(q(ed, ".tg-body").contains(caretEl())).toBe(true);
  });

  it("takes the text after the caret with it, above what is there", () => {
    const ed = editor(BLOCKS.toggle("Step one and two", "Rest"));
    caret(q(ed, ".tg-title"), 8);
    press("Enter");
    expect(q(ed, ".tg-title").textContent).toBe("Step one");
    expect(lines(ed)).toEqual([" and two", "Rest"]);
  });

  it("at the start of a title makes a line above", () => {
    const ed = editor(BLOCKS.toggle("T", "B"));
    caret(q(ed, ".tg-title"), "start");
    press("Enter");
    expect(ed.firstElementChild?.tagName).toBe("P");
    expect(q(ed, ".tg-title").textContent).toBe("T");
  });

  it("in an empty title gives plain text back", () => {
    const ed = editor(BLOCKS.toggle());
    caret(q(ed, ".tg-title"), "start");
    press("Enter");
    expect(ed.querySelector(".blk")).toBeNull();
    expect(caretEl()?.tagName).toBe("P");
  });

  it("on an empty last line leaves, onto the empty line that follows", () => {
    const ed = editor(`${BLOCKS.toggle("T", "B")}<p>after</p>`);
    q(ed, ".tg-body").insertAdjacentHTML("beforeend", "<p><br></p>");
    caret(q(ed, ".tg-body").lastElementChild!, "start");
    expect(press("Enter")).toBe(true);
    expect(lines(ed)).toEqual(["B"]);
    expect(caretEl()).toBe(q(ed, ".blk").nextElementSibling);
    expect(ed.querySelectorAll(":scope > p")).toHaveLength(2);
  });

  it("on a line with text, or with Shift, is the browser's own", () => {
    const ed = editor(BLOCKS.toggle("T", "B"));
    caret(q(ed, ".tg-body p"), "end");
    expect(press("Enter")).toBe(false);
    caret(q(ed, ".tg-title"), "end");
    expect(press("Enter", { shift: true })).toBe(false);
  });

  it("outside a toggle is not touched", () => {
    const ed = editor("<p>x</p>");
    caret(q(ed, "p"), "end");
    expect(press("Enter")).toBe(false);
    expect(press("Enter", { mod: true })).toBe(false);
  });
});

describe("Ctrl+Enter", () => {
  it("closes and opens, and does not leave the caret in hidden text", () => {
    const ed = editor(BLOCKS.toggle("T", "B"));
    caret(q(ed, ".tg-body p"), "end");
    expect(press("Enter", { mod: true })).toBe(true);
    expect(open(ed)).toBe("0");
    expect(q(ed, ".tg-arrow").getAttribute("aria-expanded")).toBe("false");
    expect(caretEl()?.className).toBe("tg-title");
    press("Enter", { mod: true });
    expect(open(ed)).toBe("1");
  });
});

describe("Backspace and Delete", () => {
  it("at the start of the title gives plain text back and keeps the content", () => {
    const ed = editor(BLOCKS.qa("Why?", "Because"));
    caret(q(ed, ".tg-title"), "start");
    expect(press("Backspace")).toBe(true);
    expect(ed.querySelector(".blk")).toBeNull();
    expect([...ed.children].map(c => c.outerHTML).slice(0, 2)).toEqual(["<p>Why?</p>", "<p>Because</p>"]);
  });

  it("in the middle of a title, or over a selection, is the browser's own", () => {
    const ed = editor(BLOCKS.toggle("Title", "B"));
    caret(q(ed, ".tg-title"), 2);
    expect(press("Backspace")).toBe(false);
    getSelection()!.selectAllChildren(q(ed, ".tg-title"));
    expect(press("Backspace")).toBe(false);
  });

  it.each(["Delete", "x"])("%s over a triple-clicked title leaves the line below it alone", key => {
    const ed = editor(BLOCKS.toggle("Title", "B"));
    getSelection()!.setBaseAndExtent(q(ed, ".tg-title").firstChild!, 0, q(ed, ".tg-body p"), 0);
    expect(press(key)).toBe(false);
    expect(getSelection()!.toString()).toBe("Title");
    expect(q(ed, ".tg-title").contains(getSelection()!.focusNode)).toBe(true);
  });

  it("Shift and an arrow can still select on past the title", () => {
    const ed = editor(BLOCKS.toggle("Title", "B"));
    getSelection()!.setBaseAndExtent(q(ed, ".tg-title").firstChild!, 0, q(ed, ".tg-body p"), 0);
    press("ArrowDown", { shift: true });
    expect(q(ed, ".tg-body").contains(getSelection()!.focusNode)).toBe(true);
  });

  it("a selection that really reaches into the content is left as it is", () => {
    const ed = editor(BLOCKS.toggle("Title", "Body"));
    getSelection()!.setBaseAndExtent(q(ed, ".tg-title").firstChild!, 0, q(ed, ".tg-body p").firstChild!, 2);
    press("Delete");
    expect(q(ed, ".tg-body").contains(getSelection()!.focusNode)).toBe(true);
  });

  it("at the start of the first line goes back to the title", () => {
    const ed = editor(BLOCKS.toggle("T", "B"));
    caret(q(ed, ".tg-body p"), "start");
    expect(press("Backspace")).toBe(true);
    expect(caretEl()?.className).toBe("tg-title");
    expect(lines(ed)).toEqual(["B"]);
  });

  it("after a closed toggle never hides the line in it", () => {
    const ed = editor(`${BLOCKS.qa("Q", "A").replace("<p><br></p>", "")}<p>mine</p>`);
    setToggleOpen(q(ed, ".blk"), false);
    caret(ed.lastElementChild!, "start");
    expect(press("Backspace")).toBe(true);
    expect(ed.lastElementChild?.textContent).toBe("mine");
    expect(lines(ed)).toEqual(["A"]);
    expect(caretEl()?.className).toBe("tg-title");
  });

  it("Delete does not pull a title and its neighbours together", () => {
    const ed = editor(`<p>before</p>${BLOCKS.qa("Q", "A")}`);
    caret(q(ed, "p"), "end");
    expect(press("Delete")).toBe(true);
    caret(q(ed, ".tg-title"), "end");
    expect(press("Delete")).toBe(true);
    expect(q(ed, "p").textContent).toBe("before");
    expect(q(ed, ".tg-title").textContent).toBe("Q");
    expect(lines(ed)).toEqual(["A"]);
  });
});

describe("notes that are already saved", () => {
  const bar = '<div class="tbl-bar" contenteditable="false"><button class="sbtn" data-act="open">Show Answer</button></div>';
  const oldQa = (qs: string, a: string, body = true) =>
    `<div class="blk" data-blk="qa" data-open="1"><button class="blk-x" data-act="del">×</button><div class="blk-h">Practice</div>${body ? `<div class="blk-body">${qs}</div>` : qs}${bar}<div class="qa-a">${a}</div></div>`;

  it.each([true, false])("rebuilds an old question, closed (body wrapper: %s)", body => {
    const ed = editor(oldQa('<div class="qa-q">Why <b>so</b>?</div>', "Because <i>x</i>", body), true);
    expect(q(ed, ".tg-title").innerHTML).toBe("Why <b>so</b>?");
    expect(q(ed, ".tg-body").innerHTML).toBe("<p>Because <i>x</i></p>");
    expect(open(ed)).toBe("0");
    expect(ed.querySelector(".qa-q, .qa-a, .tbl-bar, .sbtn, .blk-h, .blk-x")).toBeNull();
    expect(ed.querySelectorAll(".blk-handle")).toHaveLength(1);
  });

  it("keeps the extra lines the old Enter made", () => {
    const ed = editor(oldQa('<div class="qa-q">Q</div><div class="qa-q">next</div><div class="qa-q"><br></div>', "A<div>more</div>"), true);
    expect(q(ed, ".tg-title").textContent).toBe("Q");
    expect(lines(ed)).toEqual(["next", "A", "more"]);
    const tg = editor('<div class="blk" data-blk="toggle" data-open="0"><div class="tg-head"><button class="tg-arrow" data-act="open">▶</button><div class="tg-title">T</div><div class="tg-title">next</div></div><div class="tg-body"><p>B</p></div></div>', true);
    expect(lines(tg)).toEqual(["next", "B"]);
    expect(q(tg, ".tg-arrow").textContent).toBe("");
    expect(open(tg)).toBe("0");
  });

  it("empties the old prompt sentences, and stays open for an answer", () => {
    const ed = editor(oldQa('<div class="qa-q">Write a question to test yourself.</div>', "Write the answer here."), true);
    expect(q(ed, ".tg-title").dataset.empty).toBe("1");
    expect(q(ed, ".tg-body").dataset.empty).toBe("1");
    expect(open(ed)).toBe("1");
  });

  it("completes one a model wrote without its controls", () => {
    const ed = editor('<div class="blk" data-blk="qa" data-open="0"><div class="tg-head"><div class="tg-title">Q</div></div><div class="tg-body"><p>A</p><ul><li>b</li></ul></div></div>', true);
    expect(q(ed, '.tg-head > .tg-arrow[data-act="open"]')).toBeTruthy();
    expect(q(ed, ".tg-body").innerHTML).toBe("<p>A</p><ul><li>b</li></ul>");
  });

  it("closes a question that was left open, and leaves a toggle alone", () => {
    const ed = editor(BLOCKS.qa("Q", "A").replace('data-open="0"', 'data-open="1"') + BLOCKS.toggle("T", "B"), true);
    expect([...ed.querySelectorAll<HTMLElement>(".blk")].map(b => b.dataset.open)).toEqual(["0", "1"]);
  });

  it("does not take a nested toggle's lines for its own", () => {
    const html = BLOCKS.toggle("Out", "x").replace("<p>x</p>", `<p>x</p>${BLOCKS.toggle("In", "y")}`);
    const ed = editor(html, true);
    expect(ed.innerHTML).toBe(html);
  });
});

describe("exports", () => {
  it("Markdown keeps a hidden answer, lists and all", () => {
    const ed = editor(BLOCKS.qa("Why?", "Because").replace("</p></div>", "</p><ul><li>a</li></ul></div>"));
    expect(open(ed)).toBe("0");
    expect(exportMarkdown(ed, "N")).toBe("# N\n\n**Why?**\n\nBecause\n\n- a\n");
  });

  it("the web page has both parts and no arrow", () => {
    const html = exportHTML(editor(BLOCKS.qa("Why?", "Because")), "N", "");
    expect(html).toContain("Why?");
    expect(html).toContain("Because");
    expect(html).not.toContain("<button");
  });
});
