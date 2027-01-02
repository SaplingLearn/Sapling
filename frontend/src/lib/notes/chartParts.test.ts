// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { colorAll, numberLabels, readPart, removePart, rowsOf, wordLabels, writePart } from "./chartParts";
import { notesHtml, notesPage } from "./codeEditors";
import type { ChartKind } from "./charts";
import { drawGraph, graphHTML, trackGraph } from "./useNoteGraphs";

let root: HTMLElement;
const blk = () => root.querySelector<HTMLElement>(".gx")!;
function open(kind: ChartKind) {
  root = document.createElement("div");
  root.setAttribute("data-notes", "");
  root.innerHTML = graphHTML({ kind });
  document.body.replaceChildren(root);
  drawGraph(blk());
}
const reload = () => { const html = notesHtml(root); root.innerHTML = html; drawGraph(blk()); };
const drawn = (key: string) => blk().querySelector(`[data-key="${key}"]`);

beforeEach(() => open("bar"));

describe("a part of a chart", () => {
  it("keeps its label, value and colour over a save", () => {
    writePart(blk(), "row-1", { label: "Tuesday", value: "9", color: "var(--c-sky)" });
    reload();
    expect(readPart(blk(), "row-1")).toMatchObject({ label: "Tuesday", value: "9", color: "var(--c-sky)", shared: false });
    expect(drawn("row-1")?.getAttribute("fill")).toBe("var(--c-sky)");
  });

  it("names the title and the axes", () => {
    writePart(blk(), "title", { label: "Hours" });
    writePart(blk(), "x", { label: "Day" });
    reload();
    expect(drawn("title")?.textContent).toBe("Hours");
    expect(drawn("x")?.textContent).toBe("Day");
    writePart(blk(), "x", { label: "" });
    expect(blk().hasAttribute("data-x")).toBe(false);
  });

  it("saves nothing of where the pointer is", () => {
    const before = notesHtml(root);
    const tip = root.querySelector<HTMLElement>(".ch-tip")!;
    tip.textContent = "Mon: 3";
    tip.style.opacity = "1";
    expect(notesHtml(root)).toBe(before);
  });

  it("is the same page when it is drawn again in a narrower place, and not when a value changes", () => {
    const before = notesPage(root);
    const svg = blk().querySelector(".ch-svg")!;
    const was = svg.innerHTML;
    Object.defineProperty(svg, "clientWidth", { value: 330, configurable: true });
    drawGraph(blk());
    expect(svg.innerHTML).not.toBe(was);
    expect(notesHtml(root)).not.toBe(before);
    expect(notesPage(root)).toBe(before);
    writePart(blk(), "row-1", { value: "9" });
    expect(notesPage(root)).not.toBe(before);
  });

  it("saves no prompt nobody answered", () => {
    expect(blk().querySelectorAll(".ch-empty")).toHaveLength(2);
    expect(notesHtml(root)).not.toContain("Name this axis");
  });

  it("colours every row like one of them, and removes one", () => {
    colorAll(blk(), "var(--c-rust)");
    expect(readPart(blk(), "row-4")).toMatchObject({ color: "var(--c-rust)", shared: true });
    removePart(blk(), "row-0");
    expect(readPart(blk(), "row-0")?.label).toBe("Tue");
    expect(readPart(blk(), "row-4")).toBeNull();
  });

  it("is taken back by undo, and made again by redo", () => {
    const steps: (() => void)[] = [];
    const done = trackGraph(blk(), () => notesHtml(root), (_before, undo, redo) => steps.push(undo, redo));
    writePart(blk(), "row-0", { color: "var(--c-sky)" });
    writePart(blk(), "y", { label: "Hours" });
    drawGraph(blk());
    done();
    steps[0]();
    expect([drawn("row-0")?.getAttribute("fill"), blk().dataset.y]).toEqual(["var(--brand-forest)", undefined]);
    steps[1]();
    expect([drawn("row-0")?.getAttribute("fill"), blk().dataset.y]).toEqual(["var(--c-sky)", "Hours"]);
  });
});

describe("a chart saved before rows had a colour", () => {
  it("gets the button for one", () => {
    blk().querySelectorAll(".ch-dot").forEach(d => d.remove());
    drawGraph(blk());
    expect(blk().querySelectorAll(".ch-row > .ch-dot:first-child")).toHaveLength(5);
  });
});

describe("changing the kind", () => {
  it("keeps a bar's word as a dot's name, and gives it back", () => {
    numberLabels(blk());
    expect(rowsOf(blk())[0].dataset.name).toBe("Mon");
    expect(readPart(blk(), "row-0")?.label).toBe("1");
    wordLabels(blk());
    expect(readPart(blk(), "row-0")).toMatchObject({ label: "Mon", name: "" });
  });
});
