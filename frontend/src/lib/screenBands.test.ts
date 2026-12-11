/**
 * `lib/screenBands.ts` mirrors the band math in `styles/tokens.css`. This
 * pins the two together, and pins the stylesheet's own shape: which
 * thresholds, which multipliers, which axis each token scales on, and that
 * the rounded block and its fallback say the same thing.
 */
import { describe, expect, it } from "vitest";

import { readAppCss } from "@/test-utils/appCss";

import {
  BAND_BASES,
  BAND_TOKENS,
  HEIGHT_BANDS,
  SUPPORTED_VIEWPORTS,
  WIDTH_BANDS,
  bandPx,
  bandSpace,
  heightBand,
  widthBand,
  type BandSurface,
  type BandToken,
} from "./screenBands";

const CSS = readAppCss().replace(/\/\*[\s\S]*?\*\//g, "");

/** `--name: value;` pairs inside one `{ … }` body. */
function declarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

const rootBlock = /(?:^|\n):root\s*\{([^{}]*)\}/.exec(CSS);
const ROOT = declarations(rootBlock ? rootBlock[1] : "");

/** A token value in px: `36px`, or a `var(--sp-N)` step of the spacing scale. */
function px(value: string): number {
  const step = /^var\((--[\w-]+)\)$/.exec(value);
  const literal = step ? ROOT.get(step[1]) : value;
  const m = /^(\d+)px$/.exec(literal ?? "");
  if (!m) throw new Error(`not a px value: ${value}`);
  return Number(m[1]);
}

/** `@media (width < 1366px) { :root { --band-x: 0.75; } }` → its parts. */
function bandQueries(axis: "width" | "height", token: string) {
  const re = new RegExp(
    `@media\\s*\\(${axis}\\s*(<|>=)\\s*(\\d+)px\\)\\s*\\{\\s*:root\\s*\\{\\s*${token}\\s*:\\s*([\\d.]+)\\s*;\\s*\\}\\s*\\}`,
    "g",
  );
  return [...CSS.matchAll(re)].map((m) => ({ op: m[1], at: Number(m[2]), scale: Number(m[3]) }));
}

/** What the stylesheet's queries resolve a multiplier to at a size. Later rules win. */
function cssScale(axis: "width" | "height", token: string, size: number): number {
  let scale = Number(ROOT.get(token));
  for (const q of bandQueries(axis, token)) {
    if (q.op === "<" ? size < q.at : size >= q.at) scale = q.scale;
  }
  return scale;
}

const SURFACE_SELECTOR: Record<BandSurface, RegExp> = {
  page: /(?:^|\n):root\s*\{([^{}]*)\}/,
  session: /\[data-bands="session"\]\s*\{([^{}]*)\}/,
};

describe("the screen-size bands in tokens.css", () => {
  it("start in the base band", () => {
    expect(ROOT.get("--band-x")).toBe("1");
    expect(ROOT.get("--band-y")).toBe("1");
  });

  it("switch the width multiplier at 1366, 1600 and 1920", () => {
    expect(bandQueries("width", "--band-x")).toEqual([
      { op: "<", at: 1366, scale: 0.75 },
      { op: ">=", at: 1600, scale: 1.15 },
      { op: ">=", at: 1920, scale: 1.3 },
    ]);
  });

  it("switch the height multiplier at 800 and 1000", () => {
    expect(bandQueries("height", "--band-y")).toEqual([
      { op: "<", at: 800, scale: 0.75 },
      { op: ">=", at: 1000, scale: 1.2 },
    ]);
  });

  it.each([1279, 1280, 1365, 1365.5, 1366, 1599, 1600, 1919, 1920, 2560])(
    "agree with the mirror at %spx wide",
    (width) => {
      expect(cssScale("width", "--band-x", width)).toBe(widthBand(width).scale);
    },
  );

  it.each([719, 720, 799, 799.5, 800, 999, 1000, 1440])(
    "agree with the mirror at %spx tall",
    (height) => {
      expect(cssScale("height", "--band-y", height)).toBe(heightBand(height).scale);
    },
  );

  it("name the bands the brief names", () => {
    expect(WIDTH_BANDS.map((b) => b.name)).toEqual(["compact", "base", "wide", "xwide"]);
    expect(HEIGHT_BANDS.map((b) => b.name)).toEqual(["short", "normal", "tall"]);
  });
});

describe("the six layout tokens", () => {
  const derived = /(?:^|\n):root,\s*\[data-bands\]\s*\{([^{}]*)\}/.exec(CSS);
  const rounded = /@supports\s*\(width:\s*round\(1\.5px,\s*1px\)\)\s*\{\s*:root,\s*\[data-bands\]\s*\{([^{}]*)\}\s*\}/.exec(CSS);
  const plain = declarations(derived ? derived[1] : "");
  const whole = declarations(rounded ? rounded[1] : "");

  it.each(Object.entries(BAND_TOKENS))("%s scales on its own axis", (_key, { css, axis }) => {
    expect(plain.get(css)).toBe(`calc(var(${css}-base) * var(--band-${axis}))`);
  });

  it.each(Object.entries(BAND_TOKENS))("%s is rounded to a whole pixel where round() exists", (_key, { css }) => {
    expect(whole.get(css)).toBe(`round(${plain.get(css)}, 1px)`);
  });

  it("are exactly six, in both blocks", () => {
    const names = Object.values(BAND_TOKENS).map((t) => t.css).sort();
    expect([...plain.keys()].sort()).toEqual(names);
    expect([...whole.keys()].sort()).toEqual(names);
  });

  it.each(Object.keys(BAND_BASES) as BandSurface[])("the %s surface's bases match the mirror", (surface) => {
    const block = SURFACE_SELECTOR[surface].exec(CSS);
    const decl = declarations(block ? block[1] : "");
    for (const key of Object.keys(BAND_TOKENS) as BandToken[]) {
      const value = decl.get(`${BAND_TOKENS[key].css}-base`);
      expect(value, `${surface} ${key}`).toBeDefined();
      expect(px(value as string), `${surface} ${key}`).toBe(BAND_BASES[surface][key]);
    }
  });
});

describe("bandSpace", () => {
  it("rounds halves up, as CSS round() does", () => {
    expect(bandPx(18, 0.75)).toBe(14); // 13.5
    expect(bandPx(26, 0.75)).toBe(20); // 19.5
    expect(bandPx(12, 1.15)).toBe(14); // 13.8
  });

  it("gives the design's own numbers at the design's own size", () => {
    expect(bandSpace("session", 1440, 900)).toEqual(BAND_BASES.session);
    expect(bandSpace("page", 1440, 900)).toEqual(BAND_BASES.page);
  });

  it("holds the session's space at every supported size", () => {
    const table = SUPPORTED_VIEWPORTS.map(([w, h]) => {
      const s = bandSpace("session", w, h);
      return `${w}x${h} ${widthBand(w).name}/${heightBand(h).name} padX ${s.pagePadX} padY ${s.pagePadY} section ${s.sectionGap} column ${s.columnGap} grid ${s.gridGap} stack ${s.stackGap}`;
    });
    expect(table).toEqual([
      "1280x720 compact/short padX 30 padY 21 section 27 column 18 grid 9 stack 14",
      "1280x800 compact/normal padX 30 padY 28 section 36 column 18 grid 9 stack 18",
      "1366x768 base/short padX 40 padY 21 section 27 column 24 grid 12 stack 14",
      "1440x900 base/normal padX 40 padY 28 section 36 column 24 grid 12 stack 18",
      "1512x982 base/normal padX 40 padY 28 section 36 column 24 grid 12 stack 18",
      "1536x864 base/normal padX 40 padY 28 section 36 column 24 grid 12 stack 18",
      "1600x900 wide/normal padX 46 padY 28 section 36 column 28 grid 14 stack 18",
      "1680x1050 wide/tall padX 46 padY 34 section 43 column 28 grid 14 stack 22",
      "1920x1080 xwide/tall padX 52 padY 34 section 43 column 31 grid 16 stack 22",
      "1920x1200 xwide/tall padX 52 padY 34 section 43 column 31 grid 16 stack 22",
      "2560x1440 xwide/tall padX 52 padY 34 section 43 column 31 grid 16 stack 22",
    ]);
  });
});
