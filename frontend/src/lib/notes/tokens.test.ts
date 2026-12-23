// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { exportHTML } from "./export";
import { PALETTE, nextColor } from "./graphs";
import { highlightColor, tokenValues } from "./tokens";
import { withScheme } from "./useNoteEditor";

const root = document.documentElement;
afterEach(() => root.removeAttribute("style"));

describe("tokens where var() cannot reach", () => {
  it("the highlighter is given the token's value, and a colour without a stylesheet", () => {
    expect(highlightColor()).toBe("yellow");
    root.style.setProperty("--highlight", "#f6e7b0");
    expect(highlightColor()).toBe("#f6e7b0");
  });

  it("writes out each token the page uses once, and none it cannot resolve", () => {
    root.style.setProperty("--ink-800", "#1a1814");
    expect(tokenValues("var(--ink-800) var(--ink-800) var(--nope)")).toBe(":root{--ink-800:#1a1814}");
    expect(tokenValues("no tokens")).toBe("");
  });

  it("an exported page carries the values its graphs are drawn with", () => {
    root.style.setProperty("--brand-forest", "#445d22");
    const ed = document.createElement("div");
    ed.innerHTML = `<svg><path stroke="${PALETTE[0]}"></path></svg>`;
    expect(exportHTML(ed, "T", "m")).toContain("--brand-forest:#445d22");
  });
});

describe("a new expression's colour", () => {
  it("is the first one no row wears", () => {
    expect(nextColor([])).toBe(PALETTE[0]);
    expect(nextColor([PALETTE[0], PALETTE[2]])).toBe(PALETTE[1]);
  });

  it("does not repeat the look of a row saved with the old values", () => {
    expect(nextColor(["#445D22", "#2E5F96"])).toBe(PALETTE[2]);
  });
});

describe("a typed link", () => {
  it("is https when it names no scheme", () => {
    expect(withScheme("example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(withScheme("http://example.com")).toBe("http://example.com");
    expect(withScheme("mailto:a@example.com")).toBe("mailto:a@example.com");
  });

  it("is refused when it is no address", () => {
    expect(withScheme("javascript:alert(1)")).toBe("");
    expect(withScheme("two words")).toBe("");
  });
});
