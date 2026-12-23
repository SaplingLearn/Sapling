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
  it("gives an old table the current controls and keeps its cells", () => {
    const root = load(
      `<div class="blk" data-blk="table" data-edit="0">${X}`
      + '<button class="tbl-edit" data-act="tedit">Edit</button>'
      + '<table contenteditable="false"><thead><tr><th>A</th></tr></thead><tbody><tr><td>kept</td></tr></tbody></table>'
      + '<div class="tbl-bar"><button data-act="row">+ Row</button><button data-act="col">+ Column</button>'
      + '<button data-act="tedit">Done</button></div></div>',
    );
    const acts = [...root.querySelectorAll("[data-act]")].map(b => b.getAttribute("data-act"));
    expect(acts).toEqual(["del", "rowabove", "rowbelow", "colleft", "colright", "delrow", "delcol", "del"]);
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
});
