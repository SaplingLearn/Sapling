// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { COLORS, renderChart, type ChartKind, type ChartOptions, type ChartRow } from "./charts";
import { PALETTE } from "./graphs";

const DAYS: ChartRow[] = [["Mon", 3], ["Tue", 5]];
const DOTS: ChartRow[] = [["1", 2], ["2", 4], ["3", 6]];
const BLUE = "var(--c-sky)";

function draw(kind: ChartKind, rows: ChartRow[], options?: ChartOptions, title = "T") {
  const { svg, model } = renderChart(kind, title, rows, null, options);
  const box = document.createElement("div");
  box.innerHTML = `<svg>${svg}</svg>`;
  const texts = [...box.querySelectorAll("text")].map(t => t.textContent);
  return { svg, model, box, texts, fills: [...box.querySelectorAll(".ch-hit")].map(e => e.getAttribute("fill")) };
}

describe("a chart", () => {
  it.each<ChartKind>(["bar", "line", "scatter", "pie"])("draws a %s's rows in the colours chosen for them", kind => {
    const { fills } = draw(kind, [["1", 3, { color: BLUE }], ["2", 5]]);
    expect(fills[0]).toBe(BLUE);
    expect(fills[1]).toBe(kind === "pie" ? COLORS[1].value : PALETTE[0]);
  });

  it("does not draw a colour that is not one of ours", () => {
    const { svg, fills } = draw("bar", [["a", 1, { color: '"><img src=x>' }]], { line: "red" });
    expect(fills).toEqual([PALETTE[0]]);
    expect(svg).not.toContain("<img");
  });

  it("escapes what the student wrote", () => {
    const { box } = draw("scatter", [["1", 1, { name: "<b>n</b>" }]], { x: "<i>x</i>", y: "<i>y</i>" }, "<b>t</b>");
    expect(box.querySelector("b, i")).toBeNull();
  });

  it("names each axis, and offers to while it is being edited", () => {
    expect(draw("line", DAYS, { x: "Week", y: "Score" }).texts).toEqual(expect.arrayContaining(["Week", "Score"]));
    expect(draw("line", DAYS).box.querySelectorAll(".ch-empty")).toHaveLength(2);
    expect(draw("pie", DAYS).box.querySelectorAll(".ch-empty")).toHaveLength(0);
  });

  it("has nothing to press, and no prompts, once it is done", () => {
    for (const kind of ["bar", "line", "scatter", "pie"] as const) {
      const { box } = draw(kind, DOTS, { editing: false }, "");
      expect(box.querySelectorAll("[data-key], [role], [tabindex], .ch-empty, .ch-add, .ch-grip, .pie-h")).toHaveLength(0);
    }
  });

  it("skips a row that is not finished, and still knows which row is which", () => {
    const { box } = draw("bar", [["", 1], ["b", Number.NaN], ["c", 3]]);
    expect(box.querySelector(".ch-hit")?.getAttribute("data-key")).toBe("row-2");
  });

  it("draws just the title when there is no usable data", () => {
    const { texts, model } = draw("bar", [["", Number.NaN]], {}, "Empty");
    expect(texts).toEqual(["Empty"]);
    expect(model).toBeNull();
  });
});

describe("a bar chart", () => {
  const bars = (svg: string) => [...svg.matchAll(/class="ch-hit ch-drag" data-i="\d" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)]
    .map(m => [m[1], m[2]]);

  it("offers a + slot, and keeps it while a bar is dragged, so that no bar moves or widens", () => {
    const held = renderChart("bar", "T", DAYS, { lo: 0, hi: 6, step: 2 }).svg;
    expect(held).toContain("ch-add");
    expect(bars(held)).toHaveLength(2);
    expect(bars(held)).toEqual(bars(draw("bar", DAYS).svg));
  });

  it("is drawn as wide as it is shown, with its bars no wider for it", () => {
    const [narrow, wide] = [550, 780].map(width => Number(bars(draw("bar", DAYS, { width }).svg)[0][1]));
    expect(wide).toBe(narrow);
  });
});

describe("a chart's scale", () => {
  const was = { lo: 0, hi: 100, step: 20 };
  const top = (value: number) => draw("line", [["a", value], ["b", 10]], { was }).model?.hi;

  it("stays as it was while the values suit it", () => {
    expect(top(88)).toBe(100);
    expect(top(62)).toBe(100);
  });

  it("changes for a value that is off it, or when it is far too long", () => {
    expect(top(140)).toBeGreaterThan(139);
    expect(top(30)).toBeLessThan(50);
  });
});

describe("labels under a chart", () => {
  const labels = (rows: ChartRow[]) => [...draw("bar", rows).box.querySelectorAll(".ch-lab")];

  it("lie flat while they fit, and are tilted, not cut to nothing, when they do not", () => {
    expect(labels(DAYS)[0].hasAttribute("transform")).toBe(false);
    const many = labels(Array.from({ length: 12 }, (_, i) => [`Chapter ${i}`, i]));
    expect(many.map(t => t.textContent)).toContain("Chapter 11");
    many.forEach(t => expect(t.getAttribute("transform")).toContain("rotate"));
  });
});

describe("a line chart", () => {
  it("colours the line, and the dots with it unless they have their own", () => {
    const { box, fills } = draw("line", [["a", 1], ["b", 2, { color: COLORS[2].value }]], { line: BLUE });
    expect(box.querySelector("path")?.getAttribute("stroke")).toBe(BLUE);
    expect(fills).toEqual([BLUE, COLORS[2].value]);
  });
});

describe("a scatter", () => {
  it("fits a trend line", () => {
    expect(draw("scatter", DOTS).texts).toContain("y = 2x + 0");
  });

  it("labels the dots that were given a name", () => {
    const { box } = draw("scatter", [["1", 2, { name: "Outlier" }], ["2", 4]]);
    expect([...box.querySelectorAll(".ch-lab")].map(t => t.textContent)).toEqual(["Outlier"]);
  });
});

describe("a pie", () => {
  it("labels every slice with its name and share", () => {
    expect(draw("pie", [["Labs", 1], ["Exams", 3]]).texts).toEqual(expect.arrayContaining(["Labs25%", "Exams75%"]));
    // With more room, once it is done, a longer name is still whole.
    expect(draw("pie", [["Problem sets", 1], ["Exams", 3]], { editing: false }).texts).toContain("Problem sets25%");
  });

  it("keeps the labels of thin slices apart and on the chart", () => {
    const thin: ChartRow[] = Array.from({ length: 12 }, (_, i) => [`Slice ${i}`, i ? 1 : 60]);
    const { box } = draw("pie", thin);
    const left = [...box.querySelectorAll('text[text-anchor="end"]')].map(t => Number(t.getAttribute("y")));
    expect(left.length).toBeGreaterThan(5);
    left.sort((a, b) => a - b).forEach((y, i) => {
      if (i) expect(y - left[i - 1]).toBeGreaterThanOrEqual(23.9);
      expect(y).toBeLessThan(420);
    });
  });

  it("gives each split a handle that knows its two rows", () => {
    const { box, model } = draw("pie", [["a", 1], ["b", 0], ["c", 2], ["d", 1]]);
    expect(box.querySelectorAll(".pie-h")).toHaveLength(2);
    expect(model?.slices).toEqual([0, 2, 3]);
    expect(model?.total).toBe(4);
  });
});
