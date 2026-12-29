// @vitest-environment jsdom
import katex from "katex";
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import { CHART_DATA, renderChart } from "./charts";
import { renderLegend, renderPlot } from "./graphs";
import { safeNotes, trustsTex } from "./sanitize";
import { graphHTML } from "./useNoteGraphs";

const clean = (html: string) => {
  const box = document.createElement("div");
  box.append(safeNotes(html));
  return box;
};

/** The same markup as the browser alone would read it. */
const parsed = (html: string) => {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box;
};

describe("safeNotes: what can run is removed", () => {
  it.each([
    ["an image's error handler", '<p>a</p><img src="x" onerror="alert(1)">'],
    ["a script", "<p>a</p><script>alert(1)</script>"],
    ["an svg's load handler", '<p>a</p><svg onload="alert(1)"><g></g></svg>'],
    ["a javascript: link", '<p>a</p><a href="javascript:alert(1)">b</a>'],
    ["a disguised javascript: link", '<p>a</p><a href="jav&#x09;ascript:alert(1)">b</a>'],
    ["a frame", '<p>a</p><iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ["a form", '<p>a</p><form action="https://evil.test"><button formaction="https://evil.test">b</button></form>'],
    ["a stylesheet", "<p>a</p><style>body{display:none}</style>"],
    ["a handler on a block", '<p>a</p><div class="blk" data-blk="qa" onmouseover="alert(1)">b</div>'],
  ])("%s", (_name, html) => {
    const box = clean(html);
    expect(box.innerHTML).not.toMatch(/alert|script|evil|<form|<style|<iframe|\son\w+=/i);
    expect(box.querySelector("p")?.textContent).toBe("a");
  });
});

describe("safeNotes: the editor's own markup survives unchanged", () => {
  const rows = (kind: keyof typeof CHART_DATA) => CHART_DATA[kind];
  it.each<[string, string]>([
    ["math", BLOCKS.math("\\frac{a}{b}")],
    ["matrix", BLOCKS.matrix(3)],
    ["table", BLOCKS.table()],
    ["checklist", BLOCKS.check()],
    ["toggle", BLOCKS.toggle()],
    ["practice question", BLOCKS.qa()],
    ["flashcard", BLOCKS.card()],
    ["code", BLOCKS.code("python")],
    ["divider", BLOCKS.divider()],
    ["function graph", graphHTML()],
    ["bar chart", graphHTML({ kind: "bar", ...rows("bar") })],
    ["pie chart", graphHTML({ kind: "pie", ...rows("pie") })],
    ["drawn chart", `<svg viewBox="0 0 1 1">${renderChart("bar", "T", [["a", 1], ["b", 2]]).svg}</svg>`],
    ["graph slider", '<label class="pl-sl" data-p="a"><span>a</span><input type="range" min="-10" max="10" step="0.1" value="1" aria-label="a"><output>1</output></label>'],
    ["inline text", '<h2>H</h2><p>a <strong>b</strong> <em>c</em> <u>d</u> <s>e</s> <code>f</code><br></p><ol><li>g</li></ol><blockquote>h</blockquote>'],
    ["a highlight", '<p><span style="background-color: rgb(255, 236, 179);">a</span></p>'],
    ["a sized table column", '<table style="width: 300px;"><colgroup><col style="width: 40px;"></colgroup><tbody><tr><td colspan="2">a</td></tr></tbody></table>'],
    ["links", '<p><a href="https://a.test/b?c=d&amp;e">x</a> <a href="mailto:a@b.test">y</a></p>'],
    ["LaTeX with an arrow and a bracket", '<p><span class="imath" contenteditable="false" data-tex="a --> b, x \\in [0,1]>0 < 2"></span></p>'],
  ])("%s", (_name, html) => {
    const want = parsed(html);
    // An unlit button is built as `class="sbtn "`; the space is all that goes.
    want.querySelectorAll("[class]").forEach(e => e.setAttribute("class", e.getAttribute("class")!.trim()));
    expect(clean(html).innerHTML).toBe(want.innerHTML);
  });
});

describe("a graph row's stored colour is text, not markup", () => {
  const color = '"><img src=x onerror=alert(1)>';
  const view = { cx: 0, cy: 0, s: 0.03 };
  it.each([["y = x"], ["x = 2"], ["(1, 2)"]])("%s", src => {
    const rows = [{ src, color }];
    const near = { px: 320, py: 200 };
    expect(parsed(renderPlot(rows, view, {}, near).svg).querySelector("img")).toBeNull();
    expect(parsed(renderLegend(rows, {})).querySelector("img")).toBeNull();
  });

  it("nor is a slider's stored name", () => {
    expect(parsed(renderLegend([], { "<img src=x onerror=alert(1)>": 1 })).querySelector("img"))
      .toBeNull();
  });
});

describe("trustsTex", () => {
  const draw = (tex: string) =>
    parsed(katex.renderToString(tex, { throwOnError: false, strict: false, trust: trustsTex }));

  it("lets the editor mark up its own slots and caret", () => {
    const box = draw("\\htmlData{pos=3}{\\htmlClass{mslot}{x}}");
    expect(box.querySelector('[data-pos="3"] .mslot')).not.toBeNull();
  });

  it("keeps an ordinary link", () => {
    expect(draw("\\href{https://a.test}{x}").querySelector("a")?.getAttribute("href"))
      .toBe("https://a.test");
  });

  it.each([
    "\\href{javascript:alert(1)}{x}",
    "\\url{javascript:alert(1)}",
    "\\includegraphics{https://evil.test/a.png}",
    "\\htmlStyle{position:fixed}{x}",
    "\\htmlId{root}{x}",
  ])("refuses %s", tex => {
    const box = draw(tex);
    expect(box.querySelector("a, img, #root, [style*='fixed']")).toBeNull();
  });
});
