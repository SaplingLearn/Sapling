// @vitest-environment jsdom
/**
 * The code editor in a note's code block: the typing a student expects of one,
 * and that none of it reaches what is saved except the code.
 *
 * jsdom lays nothing out, so what the editor looks like, and the keys that
 * depend on where a line wraps, are `e2e/library-notes-code.spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";

import { BLOCKS } from "./blocks";
import {
  closeCodeEditors, codeHistory, focusCode, handleCodeKeyDown, lockCodeEditors, notesHtml, openCodeEditors,
  setCodeLang,
} from "./codeEditors";
import { detectLang } from "./codeHighlight";
import { safeNotes } from "./sanitize";

let root: HTMLElement;
const onChange = vi.fn();

beforeEach(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  root = document.createElement("div");
  root.setAttribute("data-notes", "");
  root.contentEditable = "true";
  root.tabIndex = 0;
  document.body.replaceChildren(root);
  onChange.mockReset();
});
afterEach(() => closeCodeEditors());

const block = (code: string, lang = "python") => {
  const tmp = document.createElement("div");
  tmp.innerHTML = BLOCKS.code(lang);
  tmp.querySelector("code")!.textContent = code;
  return tmp.innerHTML;
};
const refresh = () => openCodeEditors(root, () => ({ readOnly: false, onChange }));

async function open(html: string) {
  root.replaceChildren(safeNotes(html));
  refresh();
  await vi.waitFor(() => expect(root.querySelector(".cm-content")).toBeTruthy(), { timeout: 10_000 });
  return EditorView.findFromDOM(root.querySelector<HTMLElement>(".cm-editor")!)!;
}
const saved = () => root.querySelector(".code-ed code")!.textContent;
const press = (view: EditorView, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  view.contentDOM.dispatchEvent(e);
  return e;
};
const caretTo = (view: EditorView, at: number, to = at) => view.dispatch({ selection: { anchor: at, head: to } });

describe("typing", () => {
  it("Enter starts a new line, and keeps it", async () => {
    const view = await open(block("a = 1"));
    caretTo(view, 5);
    press(view, "Enter");
    expect(saved()).toBe("a = 1\n");
    expect(onChange).toHaveBeenCalled();
  });

  it("Enter after a colon goes one level in, once Python has loaded", async () => {
    const view = await open(block("def f():"));
    await vi.waitFor(() => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "def f():" }, selection: { anchor: 8 } });
      press(view, "Enter");
      expect(saved()).toBe("def f():\n    ");
    }, { timeout: 10_000 });
  });

  it.each([
    ["python", "x", 1, "x   "], ["python", "", 0, "    "],
    ["javascript", "x", 1, "x "], ["go", "", 0, "\t"],
  ])("Tab in %s goes to the next stop (%j)", async (lang, code, at, want) => {
    const view = await open(block(code, lang));
    caretTo(view, at);
    expect(press(view, "Tab").defaultPrevented).toBe(true);
    expect(saved()).toBe(want);
  });

  it("Tab and Shift+Tab move the selected lines in and out", async () => {
    const view = await open(block("a\nb"));
    caretTo(view, 0, 3);
    press(view, "Tab");
    expect(saved()).toBe("    a\n    b");
    press(view, "Tab", { shiftKey: true });
    expect(saved()).toBe("a\nb");
  });

  it("numbers every line", async () => {
    await open(block("a\nb\nc"));
    const numbers = [...root.querySelectorAll<HTMLElement>(".cm-lineNumbers .cm-gutterElement")]
      .filter(g => g.style.visibility !== "hidden").map(g => g.textContent);
    expect(numbers).toEqual(["1", "2", "3"]);
  });

  it("the toolbar's Undo and Redo reach the code the caret is in", async () => {
    const view = await open(block("a"));
    view.dispatch({ changes: { from: 1, insert: "b" } });
    const blk = root.querySelector(".blk")!;
    expect(codeHistory(blk, true)).toBe(true);
    expect(saved()).toBe("a");
    codeHistory(blk, false);
    expect(saved()).toBe("ab");
    expect(codeHistory(root.querySelector("p"), true)).toBe(false);
  });
});

describe("what is saved", () => {
  it("is the code and its language, and nothing of the editor", async () => {
    const view = await open(`<p>before</p>${block("if a < b:\n    pass")}`);
    view.dispatch({ changes: { from: 0, insert: "# <b>&amp;\n" } });
    const html = notesHtml(root);
    expect(html).not.toMatch(/cm-|code-cm/);
    const again = safeNotes(html);
    expect(again.querySelector(".code-ed code")!.textContent).toBe("# <b>&amp;\nif a < b:\n    pass");
    expect(again.querySelector<HTMLElement>(".blk")!.dataset.lang).toBe("python");
  });

  it("opening a note changes nothing in it", async () => {
    const html = `<p>x</p>${block("a = 1")}`;
    await open(html);
    expect(notesHtml(root)).toBe(html);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("the prompt older blocks were filled with is no longer code", async () => {
    await open(block("// Type your code here\n"));
    expect(saved()).toBe("");
    expect(root.querySelector(".cm-placeholder")?.textContent).toBe("Type or paste code");
  });

  it("an event in the code never reaches the note's own handlers", async () => {
    const view = await open(block("a"));
    const seen = vi.fn();
    for (const type of ["keydown", "input", "paste"]) root.addEventListener(type, seen);
    press(view, "x");
    view.contentDOM.dispatchEvent(new Event("input", { bubbles: true }));
    expect(seen).not.toHaveBeenCalled();
  });

  it("a finalized note cannot be typed in", async () => {
    const view = await open(block("a"));
    lockCodeEditors(true);
    expect(view.contentDOM.getAttribute("contenteditable")).toBe("false");
    press(view, "Enter");
    expect(saved()).toBe("a");
  });
});

describe("moving between the note and the code", () => {
  const at = () => window.getSelection()!.anchorNode;

  it("the arrows leave from the first and last lines only", async () => {
    const view = await open(`<p>up</p>${block("a\nb")}`);
    caretTo(view, 0);
    press(view, "ArrowDown");
    expect(root.querySelector(".blk")!.contains(at()) || at() !== root.lastElementChild).toBe(true);
    caretTo(view, 3);
    press(view, "ArrowDown");
    expect(root.lastElementChild!.contains(at())).toBe(true);
    caretTo(view, 0);
    press(view, "ArrowUp");
    expect(root.firstElementChild!.contains(at())).toBe(true);
  });

  it("makes a line to go to when the block is the last thing in the note", async () => {
    const view = await open(block("a").replace("<p><br></p>", ""));
    caretTo(view, 1);
    press(view, "ArrowDown");
    expect(root.lastElementChild!.tagName).toBe("P");
    expect(root.lastElementChild!.contains(at())).toBe(true);
  });

  it("Backspace below the code goes into it, and never deletes it", async () => {
    const view = await open(`${block("abc").replace("<p><br></p>", "")}<p>next</p>`);
    window.getSelection()!.collapse(root.querySelector("p")!.firstChild, 0);
    expect(handleCodeKeyDown("Backspace")).toBe(true);
    expect(view.hasFocus).toBe(true);
    expect(view.state.selection.main.head).toBe(3);
    expect(root.querySelector("p")!.textContent).toBe("next");
    window.getSelection()!.collapse(root.querySelector("p")!.firstChild, 2);
    expect(handleCodeKeyDown("Backspace")).toBe(false);
  });

  it("Backspace on an empty line below takes the line, unless it is the last", async () => {
    await open(`${block("abc").replace("<p><br></p>", "")}<p><br></p><p>next</p>`);
    window.getSelection()!.collapse(root.querySelector("p"), 0);
    expect(handleCodeKeyDown("Backspace")).toBe(true);
    expect([...root.querySelectorAll("p")].map(p => p.textContent)).toEqual(["next"]);
    expect(saved()).toBe("abc");
  });

  it("Backspace in an empty block takes the block away", async () => {
    const view = await open(block(""));
    press(view, "Backspace");
    expect(root.innerHTML).toBe("<p><br></p>");
    expect(onChange).toHaveBeenCalled();
  });

  it("a new block has the caret as soon as it opens", async () => {
    root.innerHTML = block("");
    focusCode(root.querySelector<HTMLElement>(".blk")!);
    refresh();
    await vi.waitFor(() => expect(document.activeElement?.className).toContain("cm-content"), { timeout: 10_000 });
  });

  it("a block that has gone is let go of, and one that comes back opens again", async () => {
    await open(block("a"));
    const blk = root.querySelector(".blk")!;
    blk.remove();
    refresh();
    expect(blk.querySelector(".cm-editor")).toBeNull();
    root.prepend(blk);
    refresh();
    await vi.waitFor(() => expect(blk.querySelector(".cm-editor")).toBeTruthy());
  });
});

describe("the language", () => {
  it.each([
    ["python", "def area(r):\n    return 3.14 * r ** 2\n\nprint(area(2))"],
    ["java", "public class Main {\n  public static void main(String[] args) {\n    System.out.println(1);\n  }\n}"],
    ["c", "#include <stdio.h>\nint main(void) {\n  printf(\"hi\");\n}"],
    ["csharp", "using System;\npublic class A {\n  static void Main() { Console.WriteLine(1); }\n}"],
    ["javascript", "const total = items.map(i => i.price);\nconsole.log(total);"],
    ["typescript", "function area(r: number): number {\n  return r * r;\n}"],
    ["go", "package main\n\nfunc main() {\n\tx := 1\n}"],
    ["rust", "fn main() {\n    let mut x = 1;\n    println!(\"{}\", x);\n}"],
    ["html", "<div class=\"a\">hi</div>"],
    ["python", "for i in range(3):\n    total += i"],
    ["cpp", "#include <iostream>\nint main() {\n  std::cout << 1 << std::endl;\n}"],
    ["sql", "SELECT name, COUNT(*) FROM students GROUP BY name;"],
  ])("is recognised as %s", (lang, code) => expect(detectLang(code)).toBe(lang));

  it("is not guessed from a word", () => {
    expect(detectLang("hello")).toBe("");
    expect(detectLang("Remember to import the data")).toBe("");
    expect(detectLang("")).toBe("");
  });

  it("is named beside the picker while it is automatic, and that is not saved", async () => {
    await open(block("def area(r):\n    return 3.14 * r ** 2\n\nprint(area(2))", "auto"));
    expect(root.querySelector(".code-found")?.textContent).toBe("Python");
    expect(notesHtml(root)).not.toContain("code-found");
    const blk = root.querySelector<HTMLElement>(".blk")!;
    setCodeLang(blk, "java");
    expect(blk.dataset.lang).toBe("java");
    expect(root.querySelector(".code-lang")!.textContent).toBe("Java");
    expect(root.querySelector(".code-found")).toBeNull();
    expect(root.querySelector(".cm-content")!.getAttribute("aria-label")).toBe("Code, Java");
  });
});
