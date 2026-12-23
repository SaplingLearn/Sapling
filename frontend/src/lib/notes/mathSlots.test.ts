import { describe, expect, it } from "vitest";

import {
  backspaceAt, exitRight, fractionAt, insertTpl, makeFraction, matchClose,
  MATH_GROUPS, matchOpen, nextBox, slotCtx, slotList, slotTex, SYMBOL_LABEL,
  toTex,
} from "./mathSlots";

describe("matchClose", () => {
  it("finds the matching brace, nested groups included", () => {
    expect(matchClose("{a}", 0)).toBe(2);
    expect(matchClose("{a{b}c}d", 0)).toBe(6);
    expect(matchClose("[n]", 0)).toBe(2);
  });

  it("skips an escaped brace", () => {
    // `\}` is a literal brace in the output, not the end of the group.
    expect(matchClose("{a\\}b}", 0)).toBe(5);
  });

  it("answers -1 when the group never closes", () => {
    expect(matchClose("{abc", 0)).toBe(-1);
  });
});

describe("slotTex", () => {
  it("turns an empty group into a dashed slot, carrying its source position", () => {
    const out = slotTex("\\frac{}{}");
    expect(out).toContain("\\htmlClass{mslot}");
    // `\frac{` is 6 characters, so the first slot's content starts at 6.
    expect(out).toContain("pos=6");
  });

  it("makes a FILLED group clickable too, and recurses into it", () => {
    const out = slotTex("\\frac{a+b}{2}");
    expect(out).toContain("\\htmlClass{mgrp}");
    expect((out.match(/htmlClass\{mgrp\}/g) || []).length).toBe(2);
  });

  it("leaves the body of \\text alone", () => {
    const out = slotTex("\\text{hello}");
    expect(out).toBe("\\text{hello}");
  });

  it("does not split a control sequence", () => {
    expect(slotTex("\\lambda x")).toBe("\\lambda x");
  });

  it("treats a root index as a group", () => {
    expect(slotTex("\\sqrt[]{x}")).toContain("mslot");
  });

  it("offsets nested positions against the whole equation", () => {
    const out = slotTex("\\frac{\\sqrt{}}{2}");
    // `\sqrt`'s empty group opens at index 11, so its content starts at 12 —
    // counted against the whole equation, not against the fragment.
    expect(out).toContain("pos=12");
  });
});

describe("slotList", () => {
  it("lists where each empty slot starts, in source order", () => {
    expect(slotList("\\frac{}{}")).toEqual([6, 8]);
    expect(slotList("x^2")).toEqual([]);
  });
});

describe("slotCtx", () => {
  it("opens an empty group with the caret at its start", () => {
    const raw = "\\frac{}{}";
    expect(slotCtx(raw, 6)).toEqual({ ctx: { start: 6, end: 6, root: false }, caret: 0 });
  });

  it("opens a filled group with the caret at its END, so typing extends it", () => {
    const raw = "\\frac{ab}{2}";
    expect(slotCtx(raw, 6)).toEqual({ ctx: { start: 6, end: 8, root: false }, caret: 2 });
  });

  it("falls back to the whole equation when the position names no group", () => {
    const raw = "x + 1";
    expect(slotCtx(raw, 2).ctx).toEqual({ start: 0, end: raw.length, root: true });
  });
});

describe("nextBox", () => {
  const raw = "\\frac{}{}";

  it("Tab walks from one slot to the next", () => {
    const first = slotCtx(raw, 6);
    const second = nextBox(raw, first.ctx, first.caret);
    expect(second?.ctx.start).toBe(8);
  });

  it("Shift+Tab walks back", () => {
    const second = slotCtx(raw, 8);
    const back = nextBox(raw, second.ctx, second.caret, true);
    expect(back?.ctx.start).toBe(6);
  });

  it("steps out to the root past the trailing empty groups", () => {
    const last = slotCtx(raw, 8);
    const out = nextBox(raw, last.ctx, last.caret);
    expect(out?.ctx.root).toBe(true);
    expect(out?.caret).toBe(raw.length);
  });

  it("has nowhere to go from a root with no slots", () => {
    expect(nextBox("x+1", { start: 0, end: 3, root: true }, 3)).toBeNull();
  });
});

describe("insertTpl", () => {
  const root = (raw: string) => ({ start: 0, end: raw.length, root: true });

  it("inserts at the caret and lands in the template's first slot", () => {
    const out = insertTpl("", root(""), 0, 0, "\\frac{}{}");
    expect(out.raw).toBe("\\frac{}{}");
    expect(out.ctx.start).toBe(6);
  });

  it("puts the caret past a template with no slots", () => {
    const out = insertTpl("x", root("x"), 1, 1, "\\pi ");
    expect(out.raw).toBe("x\\pi ");
    expect(out.caret).toBe(5);
  });

  it("spaces a letter off the control sequence before it", () => {
    const out = insertTpl("\\alpha", root("\\alpha"), 6, 6, "x");
    expect(out.raw).toBe("\\alpha x");
  });

  it("replaces a selection", () => {
    const out = insertTpl("abc", root("abc"), 0, 3, "z");
    expect(out.raw).toBe("z");
  });
});

describe("fractionAt", () => {
  it("takes the term before the slash", () => {
    expect(fractionAt("12", 2)).toEqual({ term: "12", from: 0 });
    expect(fractionAt("x+ab", 4)).toEqual({ term: "ab", from: 2 });
    expect(fractionAt("\\pi", 3)).toEqual({ term: "\\pi", from: 0 });
  });

  it("is null when there is no term, so a bare slash stays a slash", () => {
    expect(fractionAt("x+", 2)).toBeNull();
    expect(fractionAt("", 0)).toBeNull();
  });
});

describe("toTex", () => {
  it("maps typed unicode onto the LaTeX it means", () => {
    // A replacement keeps its trailing space: `\pi x` must not become `\pix`.
    expect(toTex("x² + π")).toBe("x^2 + \\pi ");
    expect(toTex("a ≤ b")).toBe("a \\le  b");
  });
});

describe("typing structures, the way Bluebook's editor does", () => {
  const BS = String.fromCharCode(92);

  it("`/` stacks the term just typed into a fraction", () => {
    // `3/` is a fraction of 3, with the caret in its denominator — not two
    // characters. Desmos (inside Bluebook) is where students meet this.
    const out = makeFraction("3", 1);
    expect(out.raw).toBe(BS + "frac{3}{}");
    expect(out.raw.slice(out.caret)).toBe("}");
  });

  it("takes a multi-character term, and a control sequence, as the numerator", () => {
    expect(makeFraction("12x", 3).raw).toBe(BS + "frac{12x}{}");
    expect(makeFraction(BS + "pi", 3).raw).toBe(BS + "frac{" + BS + "pi}{}");
  });

  it("opens an empty fraction when there is nothing to take", () => {
    const out = makeFraction("", 0);
    expect(out.raw).toBe(BS + "frac{}{}");
    // The caret sits inside the empty denominator, so only its brace is left.
    expect(out.raw.slice(out.caret)).toBe("}");
  });

  it("keeps what follows the caret", () => {
    expect(makeFraction("3+x", 1).raw).toBe(BS + "frac{3}{}+x");
  });

  it("Right steps from a numerator into the denominator", () => {
    const raw = BS + "frac{a}{b}";
    // caret just before the numerator's closing brace
    expect(exitRight(raw, raw.indexOf("}"))).toBe(raw.indexOf("}") + 2);
  });

  it("Right steps out of the last group to the baseline", () => {
    const raw = "x^{2}";
    expect(exitRight(raw, 4)).toBe(5);
  });

  it("says nothing to do when the caret is not at a group's end", () => {
    expect(exitRight("x^{2}", 3)).toBeNull();
    expect(exitRight("abc", 1)).toBeNull();
  });
});

/** A literal backslash, so no test has to escape LaTeX twice. */
const BS = String.fromCharCode(92);

describe("matchOpen", () => {
  it("finds the brace a close belongs to, nested groups included", () => {
    expect(matchOpen("{a}", 2)).toBe(0);
    expect(matchOpen("{a{b}c}d", 6)).toBe(0);
    expect(matchOpen("{a{b}c}d", 4)).toBe(2);
  });

  it("answers -1 when nothing opened it", () => {
    expect(matchOpen("a}b", 1)).toBe(-1);
  });
});

describe("backspaceAt", () => {
  const SQRT = BS + "sqrt{}";
  const ROOT = BS + "sqrt[]{}";

  it("takes an empty square root away whole", () => {
    // The caret sits in its empty box, which is where picking it leaves it.
    const out = backspaceAt(SQRT, SQRT.length - 1);
    expect(out).toEqual({ raw: "", caret: 0 });
  });

  it("takes an nth root away whole, index and all", () => {
    // Deleting one character at a time here is what produced unreadable
    // source, and a wall of red code in the line.
    const out = backspaceAt(ROOT, ROOT.indexOf("[") + 1);
    expect(out).toEqual({ raw: "", caret: 0 });
  });

  it("keeps what a structure held when the structure goes", () => {
    const raw = BS + "frac{ab}{c}";
    const out = backspaceAt(raw, raw.indexOf("{") + 1);
    expect(out).toEqual({ raw: "abc", caret: 0 });
  });

  it("steps inside a structure from just after it, rather than breaking it", () => {
    const raw = "x" + BS + "sqrt{9}";
    const out = backspaceAt(raw, raw.length);
    // Nothing deleted yet: the caret is now at the end of the root's box.
    expect(out).toEqual({ raw, caret: raw.length - 1 });
  });

  it("takes a symbol away whole", () => {
    const raw = "2" + BS + "pi ";
    expect(backspaceAt(raw, raw.length)).toEqual({ raw: "2", caret: 1 });
  });

  it("is one character anywhere else", () => {
    expect(backspaceAt("abc", 3)).toEqual({ raw: "ab", caret: 2 });
  });

  it("has nothing to do at the start", () => {
    expect(backspaceAt("abc", 0)).toBeNull();
  });

  it("never leaves source KaTeX cannot read", () => {
    // Backspace held down over a half-built equation: every step parses.
    let raw = BS + "frac{3}{4}+" + BS + "sqrt{x}";
    let caret = raw.length;
    for (let i = 0; i < 40 && caret > 0; i += 1) {
      const out = backspaceAt(raw, caret);
      if (!out) break;
      ({ raw, caret } = out);
      expect(balanced(raw)).toBe(true);
    }
    // What is left is the plain characters the structures held, with the
    // caret in front of them: no brace, no half-written command.
    expect(raw).toMatch(/^[0-9a-zA-Z+]*$/);
    expect(caret).toBe(0);
  });
});

/** Every brace closes, and no control sequence is left half-written. */
function balanced(tex: string): boolean {
  let depth = 0;
  for (let i = 0; i < tex.length; i += 1) {
    if (tex[i] === BS) { i += 1; continue; }
    if (tex[i] === "{") depth += 1;
    if (tex[i] === "}") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0 && !/\\[a-zA-Z]*$/.test(tex);
}

describe("the symbol groups", () => {
  const group = (id: string) => MATH_GROUPS.find(g => g.id === id)!;
  const inserts = (id: string) => group(id).items.map(([, tpl]) => tpl);

  it("offers the keys an equation is actually built from", () => {
    // They are on the keyboard, but someone building an equation in the
    // panel should not have to leave it to add one.
    expect(inserts("operators")).toContain("+");
    expect(inserts("operators")).toContain("-");
    expect(inserts("relations")).toContain("=");
  });

  it("leads each group with them", () => {
    expect(group("operators").items[0][1]).toBe("+");
    expect(group("relations").items[0][1]).toBe("=");
  });

  it("every item a group offers is a known symbol", () => {
    // `pick` drops a label it cannot find, so a typo would silently shorten
    // a group rather than fail.
    for (const g of MATH_GROUPS) {
      expect(g.items.length).toBeGreaterThan(0);
      for (const [, tpl] of g.items) expect(SYMBOL_LABEL[tpl]).toBeTruthy();
    }
  });
});
