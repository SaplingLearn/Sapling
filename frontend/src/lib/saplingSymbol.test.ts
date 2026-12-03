/**
 * The Sapling symbol is one drawing used in several places: the nav rail and
 * the landing intro size it from `SAPLING_SYMBOL_FRAME`, the browser tab shows
 * a second copy of the file, and the originals manifest records its hash.
 * These read the files themselves, so a redraw that forgets one of them fails
 * here instead of shipping a squashed or stale mark.
 */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SAPLING_SYMBOL_FRAME, SAPLING_SYMBOL_SRC, saplingSymbolWidth } from "./saplingSymbol";

const publicFile = (path: string) => readFileSync(new URL(`../../public${path}`, import.meta.url), "utf8");

const symbol = publicFile(SAPLING_SYMBOL_SRC);

describe("the Sapling symbol", () => {
  it("is framed in code exactly as the drawing frames itself", () => {
    expect(symbol.match(/viewBox="([^"]+)"/)?.[1]).toBe(`0 0 ${SAPLING_SYMBOL_FRAME.width} ${SAPLING_SYMBOL_FRAME.height}`);
  });

  it("keeps its proportions at any height", () => {
    expect(saplingSymbolWidth(SAPLING_SYMBOL_FRAME.height)).toBe(Math.round(SAPLING_SYMBOL_FRAME.width));
    expect(saplingSymbolWidth(34) / 34).toBeCloseTo(SAPLING_SYMBOL_FRAME.width / SAPLING_SYMBOL_FRAME.height, 1);
  });

  it("is one shape in one colour", () => {
    expect(symbol.match(/<path\b/g)).toHaveLength(1);
    expect([...symbol.matchAll(/fill="([^"]+)"/g)].map((match) => match[1])).toEqual(["#416207"]);
    expect(symbol).not.toMatch(/<(linearGradient|radialGradient|style)\b|\bstroke=/);
  });

  it("is the same drawing in the browser tab", () => {
    expect(publicFile("/sapling-icon.svg")).toBe(symbol);
  });

  it("is the drawing the originals manifest records", () => {
    const manifest = JSON.parse(publicFile("/design/sapling/originals/manifest.json")) as { assets: { name: string; sha256: string }[] };
    const entry = manifest.assets.find((asset) => asset.name === "logo-symbol.svg");
    expect(entry?.sha256).toBe(createHash("sha256").update(symbol).digest("hex"));
  });
});
