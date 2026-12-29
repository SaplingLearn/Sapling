// @vitest-environment jsdom
/** What a note's code blocks and charts become in a downloaded file. */
import { describe, expect, it } from "vitest";

import { exportHTML, exportMarkdown } from "./export";
import { BLOCKS } from "./blocks";
import { writePart } from "./chartParts";
import { safeNotes } from "./sanitize";
import { drawAllGraphs, graphHTML } from "./useNoteGraphs";

function note(lang: string, code: string): HTMLElement {
  const ed = document.createElement("div");
  ed.append(safeNotes(`<p>before</p>${BLOCKS.code(lang)}`));
  ed.querySelector("code")!.textContent = code;
  // As it is on the page: the live editor sits beside the saved code.
  const live = document.createElement("div");
  live.className = "code-cm";
  live.textContent = "1 2 3 drawn by the editor";
  ed.querySelector(".code-ed")!.before(live);
  return ed;
}

describe("a code block, exported", () => {
  it("is a fenced block in its language in Markdown, indentation and all", () => {
    const md = exportMarkdown(note("python", "def f():\n    return 1\n"), "T");
    expect(md).toContain("```python\ndef f():\n    return 1\n```");
    expect(md).not.toMatch(/Auto-detect|Copy|drawn by the editor/);
  });

  it("names no language it was not given", () => {
    expect(exportMarkdown(note("auto", "x"), "T")).toContain("```\nx\n```");
  });

  it("is only the code in the HTML and PDF", () => {
    const html = exportHTML(note("python", "def f():\n    return 1"), "T", "");
    expect(html).toContain("def f():\n    return 1");
    expect(html).not.toMatch(/drawn by the editor|<select/);
  });
});

describe("a chart, exported", () => {
  function chart(kind: "bar" | "scatter"): HTMLElement {
    const ed = document.createElement("div");
    ed.setAttribute("data-notes", "");
    ed.innerHTML = graphHTML({ kind });
    writePart(ed.querySelector<HTMLElement>(".gx")!, "row-0", { name: kind === "scatter" ? "a|b" : "", color: "var(--c-sky)" });
    drawAllGraphs(ed);
    return ed;
  }

  it("is its one drawing in the HTML and PDF, with nothing of the editing", () => {
    const page = document.createElement("div");
    page.innerHTML = exportHTML(chart("bar"), "T", "");
    expect(page.querySelectorAll("svg")).toHaveLength(1);
    expect(page.querySelector(".ch-hit")?.getAttribute("fill")).toBe("var(--c-sky)");
    expect(page.querySelector("[data-key], [role], .ch-empty, .ch-add, input")).toBeNull();
  });

  it("is a table in Markdown", () => {
    expect(exportMarkdown(chart("bar"), "T")).toContain("**Study Hours**\n\n| Label | Value |\n| --- | --- |\n| Mon | 3 |");
    expect(exportMarkdown(chart("scatter"), "T")).toContain("| Hours | Score | Label |\n| --- | --- | --- |\n| 1 | 58 | a\\|b |");
  });
});
