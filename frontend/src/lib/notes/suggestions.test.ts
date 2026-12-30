// @vitest-environment jsdom
/** Clov's suggested changes and blocks, as they reach the note. */
import { beforeEach, describe, expect, it } from "vitest";

import { clovBlockHTML } from "./clovBlocks";
import { lineWith, linesToBlocks, makeEdit, rangeOf, type NoteEdit } from "./suggestions";

let ed: HTMLElement;
const note = (html: string) => { ed.innerHTML = html; };
const change = (old: string, words: string, add = false): NoteEdit => ({ old, new: words, add });
const make = (edit: NoteEdit) => makeEdit(ed, edit.old ? lineWith(ed, edit.old) : null, edit);

beforeEach(() => {
  document.body.innerHTML = '<div data-notes contenteditable="true"></div>';
  ed = document.body.firstElementChild as HTMLElement;
});

describe("finding the line", () => {
  it("reads across formatting, curly quotes and line breaks in the markup", () => {
    note("<p>One</p><p>Newton’s <b>second</b>\n  law holds</p>");
    const line = lineWith(ed, "Newton's second law")!;
    expect(line).toBe(ed.children[1]);
    expect(rangeOf(line, "second law")!.toString().replace(/\s+/g, " ")).toBe("second law");
  });
  it("takes the innermost line, and never one the page draws", () => {
    note('<ul><li>Outer<ul><li>Inner words</li></ul></li></ul><div class="blk" contenteditable="false"><p>Drawn</p></div>');
    expect(lineWith(ed, "Inner words")!.textContent).toBe("Inner words");
    expect(lineWith(ed, "Drawn")).toBeNull();
    expect(lineWith(ed, "Not there")).toBeNull();
  });
});

describe("making a change", () => {
  it("keeps the formatting around what changes, and Undo brings back the same nodes", () => {
    note("<p>The <b>mass</b> is five kg here</p>");
    const [p, bold] = [ed.firstElementChild!, ed.querySelector("b")];
    const was = ed.innerHTML;
    const step = make(change("The mass is five kg here", "The mass is six kg here"))!;
    expect(ed.innerHTML).toBe("<p>The <b>mass</b> is six kg here</p>");
    step.undo();
    expect(ed.innerHTML).toBe(was);
    expect(ed.firstElementChild).toBe(p);
    expect(ed.querySelector("b")).toBe(bold);
    step.redo();
    expect(ed.textContent).toContain("six kg");
  });
  it("does not half-change a word", () => {
    note("<p>It is <i>unstable</i> now</p>");
    make(change("It is unstable now", "It is stable now"));
    expect(ed.textContent).toBe("It is stable now");
  });
  it.each([
    ["a b", "a c b", "a c b"], ["a c b", "a b", "a b"], ["cat", "cat sat", "cat sat"],
    ["the the end", "the end", "the end"], ["old", "new", "new"], ["go go", "go go go", "go go go"],
  ])("turns %j into %j", (old, words, result) => {
    note(`<p>${old}</p>`);
    expect(make(change(old, words))).not.toBeNull();
    expect(ed.textContent).toBe(result);
  });
  it("leaves an equation it does not touch, and refuses to write over one", () => {
    const math = '<span class="imath" contenteditable="false" data-tex="x">x</span>';
    note(`<p>So ${math} is small</p>`);
    expect(make(change("is small", "is tiny"))).not.toBeNull();
    expect(ed.querySelector(".imath")).not.toBeNull();
    const was = ed.innerHTML;
    expect(make(change("So is tiny", "Therefore it was big"))).toBeNull();
    expect(ed.innerHTML).toBe(was);
  });
  it("takes a line out, with its list when that is empty", () => {
    note("<p>Keep</p><ul><li>Go</li></ul>");
    const step = make(change("Go", ""))!;
    expect(ed.innerHTML).toBe("<p>Keep</p>");
    step.undo();
    expect(ed.innerHTML).toBe("<p>Keep</p><ul><li>Go</li></ul>");
  });
  it("refuses once the line has been edited or removed", () => {
    note("<p>First words</p>");
    const line = lineWith(ed, "First words");
    line!.textContent = "Other words";
    expect(makeEdit(ed, line, change("First words", "x"))).toBeNull();
    line!.remove();
    expect(makeEdit(ed, line, change("Other words", "x"))).toBeNull();
  });
});

describe("adding", () => {
  it("goes on with the list it is in, a checklist with its boxes", () => {
    note('<ul class="check"><li data-done="1"><span class="box" contenteditable="false">✓</span><span>Read</span></li></ul>');
    make(change("Read", "- Write", true));
    const added = ed.querySelectorAll("li")[1];
    expect(added.dataset.done).toBe("0");
    expect(added.querySelector(".box")).not.toBeNull();
    expect(added.textContent).toContain("Write");
  });
  it("goes after the line's block, or before the blank last line", () => {
    note("<p>One</p><p>Two</p><p><br></p>");
    make(change("One", "Next", true));
    make(change("", "## End\n- a\n- b", true));
    expect(ed.innerHTML).toBe("<p>One</p><p>Next</p><p>Two</p><h2>End</h2><ul><li>a</li><li>b</li></ul><p><br></p>");
  });
  it("writes what a model says as text", () => {
    expect(linesToBlocks("<img src=x onerror=alert(1)>")[0].children).toHaveLength(0);
  });
});

describe("blocks", () => {
  const bad = "<img src=x onerror=alert(1)>";
  it.each([
    { kind: "cards" as const, cards: [{ front: bad, back: bad }] },
    { kind: "table" as const, rows: [[bad, "b"], ["c", bad]] },
    { kind: "chart" as const, chart: "bar" as const, title: bad, points: [{ label: bad, value: 2 }] },
    { kind: "question" as const, question: bad, answer: bad },
  ])("makes a $kind with everything escaped", block => {
    note(clovBlockHTML(block));
    expect(ed.firstElementChild).not.toBeNull();
    expect(ed.querySelector("img")).toBeNull();
  });
});
