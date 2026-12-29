// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { BLOCKS } from "./blocks";
import { normalizeLegacyBlocks } from "./legacyBlocks";

function load(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  normalizeLegacyBlocks(root);
  return root;
}

const X = '<button class="blk-x" contenteditable="false" data-act="del">×</button>';

describe("normalizeLegacyBlocks", () => {
  it("takes an old table's controls off and keeps its cells", () => {
    const root = load(
      `<div class="blk" data-blk="table" data-edit="0">${X}`
      + '<button class="tbl-edit" data-act="tedit">Edit</button>'
      + '<table contenteditable="false"><thead><tr><th>A</th></tr></thead><tbody><tr><td>kept</td></tr></tbody></table>'
      + '<div class="tbl-bar"><button data-act="row">+ Row</button><button data-act="col">+ Column</button>'
      + '<button data-act="tedit">Done</button></div></div>',
    );
    expect(root.querySelector("button, .tbl-bar")).toBeNull();
    expect(root.querySelector(".blk-body > table")).toBeTruthy();
    expect(root.querySelector("td")?.textContent).toBe("kept");
    expect(root.querySelector("table")?.hasAttribute("contenteditable")).toBe(false);
  });

  it("swaps the old remove button on any block", () => {
    const root = load(`<div class="blk" data-blk="toggle" data-open="1">${X}<div class="tg-body">b</div></div>`);
    expect(root.querySelector(".blk-x")).toBeNull();
    expect(root.querySelectorAll('.blk-handle[data-act="del"]')).toHaveLength(1);
  });

  it("leaves current blocks as they are", () => {
    const html = BLOCKS.toggle() + BLOCKS.qa() + BLOCKS.table(["A", "B"], [["", ""], ["", ""]]);
    const plain = document.createElement("div");
    plain.innerHTML = html;
    expect(load(html).innerHTML).toBe(plain.innerHTML);
  });

  it("turns a saved matrix calculator into an equation with its numbers", () => {
    const root = document.createElement("div");
    const saved = (out: string, cells: string[]) => `<div class="blk" data-blk="matrix"><div class="mx-grid">${
      cells.map(c => `<input value="${c}">`).join("")}</div><div class="mx-out">det = <b>${out}</b></div></div>`;
    root.innerHTML = saved("-2", ["1", "2", "3", "4"]) + saved("?", ["1", "", "3", "4"]);
    normalizeLegacyBlocks(root);
    expect(root.querySelector(".blk, input")).toBeNull();
    expect([...root.querySelectorAll(".math")].map(m => m.getAttribute("data-tex"))).toEqual([
      "\\det \\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix} = -2",
      "\\begin{bmatrix}1 &  \\\\ 3 & 4\\end{bmatrix}",
    ]);
  });
});
