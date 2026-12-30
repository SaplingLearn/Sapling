import { describe, expect, it } from "vitest";

import { boxesFor, matchEvery, matchLetters, readPage, type TextRun } from "./textMatch";

/** A run at (x, y) whose characters are each half its size wide. */
const run = (str: string, x: number, y: number, size = 10): TextRun => ({
  str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5, height: size,
});
const FRAME = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };
const finds = (items: TextRun[], text: string) => matchLetters(readPage(items), text) !== null;

describe("matching words on a page", () => {
  it("ignores case, spaces and hyphens", () => {
    const page = [run("We use Rate-Limiting and CSRF tokens.", 50, 700)];
    expect(finds(page, "rate limiting")).toBe(true);
    expect(finds(page, "csrf  TOKENS")).toBe(true);
  });

  it("reads one phrase split across runs, with and without a space run", () => {
    expect(finds([run("Pass", 50, 700), run("word", 70, 700), run(" ", 90, 700), run("hashing", 95, 700)], "Password hashing")).toBe(true);
  });

  it("takes ligatures apart, on the page and in the name", () => {
    expect(finds([run("Eﬃcient ﬁnite automata", 50, 700)], "finite automata")).toBe(true);
    expect(finds([run("finite automata", 50, 700)], "ﬁnite automata")).toBe(true);
  });

  it("carries a phrase over a line break", () => {
    expect(finds([run("a recursive descent", 50, 700), run("parsing method", 50, 688)], "Recursive descent parsing")).toBe(true);
  });

  it("joins a word a hyphen cut at a line's end, and finds no half of it", () => {
    const page = [run("uses recur-", 50, 700), run("sive descent", 50, 688)];
    expect(finds(page, "recursive descent")).toBe(true);
    expect(finds(page, "recur")).toBe(false);
    expect(finds(page, "sive descent")).toBe(false);
  });

  it("matches whole words only", () => {
    const page = [run("Subtrees and treetops", 50, 700)];
    expect(finds(page, "tree")).toBe(false);
    expect(finds(page, "trees")).toBe(false);
    expect(finds([run("a tree.", 50, 700)], "tree")).toBe(true);
    expect(finds([run("C++ and C# code", 50, 700)], "C")).toBe(false);
  });

  it("keeps the case of a very short name", () => {
    expect(finds([run("let r be the radius", 50, 700)], "R")).toBe(false);
    expect(finds([run("written in R today", 50, 700)], "R")).toBe(true);
  });

  it("never joins text from different parts of the page", () => {
    expect(finds([run("Password", 50, 700), run("hashing", 50, 500)], "Password hashing")).toBe(false);
    expect(finds([run("Password", 50, 700), run("hashing", 300, 700)], "Password hashing")).toBe(false);
    expect(finds([run("Password", 50, 700, 30), run("hashing", 50, 680, 10)], "Password hashing")).toBe(false);
  });

  it("says nothing rather than something close", () => {
    const page = [run("Hashing a password with a salt", 50, 700)];
    expect(finds(page, "Password hashing")).toBe(false);
    expect(finds(page, "")).toBe(false);
    expect(finds(page, " - ")).toBe(false);
  });
});

describe("the boxes", () => {
  it("covers the words, from the top left, as fractions of the page", () => {
    const page = readPage([run("use CSRF tokens", 100, 700)]);
    const [box, ...rest] = boxesFor(page, matchLetters(page, "CSRF tokens")!, FRAME);
    expect(rest).toHaveLength(0);
    // Four characters in, 5pt each: x from 120 to 175 of 600.
    expect(box.x).toBeCloseTo(120 / 600, 3);
    expect(box.w).toBeCloseTo(55 / 600, 3);
    expect(box.y).toBeLessThan(100 / 800);
    expect(box.y + box.h).toBeGreaterThan(100 / 800);
  });

  it("gives one box per line, however many runs a line has", () => {
    const page = readPage([run("recursive", 100, 700), run(" ", 145, 700), run("descent", 150, 700), run("parsing", 100, 688)]);
    const boxes = boxesFor(page, matchLetters(page, "recursive descent parsing")!, FRAME);
    expect(boxes).toHaveLength(2);
    expect(boxes[0].w).toBeCloseTo(85 / 600, 3);
    expect(boxes[1].x).toBeCloseTo(100 / 600, 3);
  });

  it("follows a turned page", () => {
    const page = readPage([run("tree", 100, 700)]);
    // The page drawn a quarter turn clockwise.
    const [box] = boxesFor(page, matchLetters(page, "tree")!, { width: 800, height: 600, transform: [0, 1, 1, 0, 0, 0] });
    expect(box.h * 600).toBeGreaterThan(box.w * 800);
  });
});

describe("finding what a student types", () => {
  const every = (items: TextRun[], text: string) => matchEvery(readPage(items), text).length;
  const page = [run("The art is art, an artist said. Rate-limiting", 50, 700), run("matters", 50, 688)];

  it("counts every place, inside words too, whatever the case", () => {
    expect(every(page, "ART")).toBe(3);
    expect(every(page, "zebra")).toBe(0);
    expect(every(page, "  ")).toBe(0);
    expect(every([run("aaaa", 50, 700)], "aa")).toBe(2);
  });

  it("keeps the spaces that are typed, over a hyphen or a line too", () => {
    expect(every(page, "art is")).toBe(1);
    expect(every(page, "rate limiting matters")).toBe(1);
    expect(every(page, "theart")).toBe(0);
  });
});
