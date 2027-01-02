// @vitest-environment jsdom
import { expect, it } from "vitest";

import { cleanPasted, oneLine } from "./pasted";

it("keeps the writing of a page, and none of the page", () => {
  const page = '<main style="background:green"><div class="bar"><button>Create Notes</button><svg></svg></div>'
    + '<div><div data-testid="x">Lecture 1</div><h2 style="color:red">Vectors</h2></div>'
    + '<p>Some <b style="x">bold</b> <a href="https://a.example" onclick="x()">link</a></p><ul><li>one</li><li></li></ul>'
    + '<div role="tabpanel" inert><p>Behind</p></div></main>';
  expect(cleanPasted(page)).toBe(
    '<p>Lecture 1</p><h2>Vectors</h2><p>Some <b>bold</b> <a href="https://a.example">link</a></p><ul><li>one</li></ul>',
  );
  expect(cleanPasted('<button>Create Notes</button>')).toBe("");
});

it("leaves alone what is no page: writing, and a note's own blocks", () => {
  expect(cleanPasted("")).toBeNull();
  expect(cleanPasted('<p style="color:red">Text</p>')).toBeNull();
  expect(cleanPasted('<p>a</p><div class="blk" data-blk="graph"><button>Done</button><svg></svg></div>')).toBeNull();
});

it("makes one line of a text for a title", () => {
  expect(oneLine(" a\n\n b\tc ")).toBe("a b c");
});
