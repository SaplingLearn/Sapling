/**
 * motion.ts mirrors the `--quiz-*` custom properties in
 * quizV2.module.css as numbers. This pins the two together: a value that
 * changes on one side only, or an entry that exists on one side only, fails
 * here. (Same pattern as lib/designTokens.test.ts.)
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAppCss } from "@/test-utils/appCss";
import {
  QUIZ_DURATION_MS,
  QUIZ_EASE,
  QUIZ_GLOBAL_BACKED,
  QUIZ_TIMING_MS,
} from "./motion";

const MODULE_CSS_PATH = path.resolve(__dirname, "../../components/quizV2/quizV2.module.css");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const MODULE_CSS = stripComments(fs.readFileSync(MODULE_CSS_PATH, "utf8"));
const APP_CSS = stripComments(readAppCss());

/** Every `--name: value;` declared in a block, first declaration wins. */
function customProps(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
    if (!out.has(m[1])) out.set(m[1], m[2].trim());
  }
  return out;
}

const quizProps = customProps(MODULE_CSS);
const appProps = customProps(APP_CSS);

const toMs = (value: string): number => {
  const m = /^(\d*\.?\d+)(ms|s)$/.exec(value);
  if (!m) throw new Error(`not a duration: ${value}`);
  return m[2] === "s" ? Math.round(Number(m[1]) * 1000) : Number(m[1]);
};

/** The CSS timing-function keywords, as the curves they are defined as. */
const KEYWORDS: Record<string, number[]> = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  linear: [0, 0, 1, 1],
};

const toBezier = (value: string): number[] => {
  if (value in KEYWORDS) return KEYWORDS[value];
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(value);
  if (!m) throw new Error(`not an easing: ${value}`);
  return m[1].split(",").map(Number);
};

const withPrefix = (prefix: string) =>
  [...quizProps.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));

describe("motion.ts mirrors quizV2.module.css", () => {
  it("finds the quiz's custom properties at all", () => {
    expect(quizProps.get("--quiz-dur-slide")).toBe("320ms");
  });

  it.each(Object.entries(QUIZ_DURATION_MS))("--quiz-dur-%s = %i ms", (key, ms) => {
    const css = quizProps.get(`--quiz-dur-${key}`);
    expect(css, `--quiz-dur-${key} is missing from quizV2.module.css`).toBeDefined();
    expect(toMs(css!)).toBe(ms);
  });

  it.each(Object.entries(QUIZ_EASE))("--quiz-ease-%s = its curve", (key, curve) => {
    const css = quizProps.get(`--quiz-ease-${key}`);
    expect(css, `--quiz-ease-${key} is missing from quizV2.module.css`).toBeDefined();
    expect([...curve]).toEqual(toBezier(css!));
  });

  it("has a TS entry for every --quiz-dur-* in the stylesheet, and the reverse", () => {
    expect(withPrefix("--quiz-dur-").sort()).toEqual(Object.keys(QUIZ_DURATION_MS).sort());
  });

  it("has a TS entry for every --quiz-ease-* in the stylesheet, and the reverse", () => {
    expect(withPrefix("--quiz-ease-").sort()).toEqual(Object.keys(QUIZ_EASE).sort());
  });
});

describe("timings that equal a global token", () => {
  it.each(Object.entries(QUIZ_GLOBAL_BACKED))("%s", (_name, entry) => {
    if ("durationToken" in entry) {
      expect(toMs(appProps.get(entry.durationToken)!), entry.durationToken).toBe(entry.durationMs);
    }
    if ("easeToken" in entry) {
      expect([...entry.ease], entry.easeToken).toEqual(toBezier(appProps.get(entry.easeToken)!));
    }
  });

  it("is what the module's own declarations use for those timings", () => {
    expect(MODULE_CSS).toMatch(/\.note\s*\{\s*animation:\s*qsNote var\(--dur\) var\(--ease\)/);
    expect(MODULE_CSS).toMatch(/\.buildBar\s*\{\s*transition:\s*width var\(--quiz-dur-build\) var\(--ease-in-out\)/);
  });
});

describe("the stylesheet's declarations use the named timings", () => {
  const declarations = [...MODULE_CSS.matchAll(/(?:^|[;{\s])(animation|transition)\s*:\s*([^;{}]+);/g)].map((m) => m[2]);

  it("finds the module's animations and transitions at all", () => {
    expect(declarations.length).toBeGreaterThan(10);
  });

  it("writes no literal duration or cubic-bezier in any of them", () => {
    const literal = declarations.filter((d) => /(?:^|[\s,])\.?\d*\.?\d+m?s\b|cubic-bezier\(/.test(d));
    expect(literal).toEqual([]);
  });

  it("references only variables that exist", () => {
    const known = new Set([...quizProps.keys(), ...appProps.keys()]);
    const used = declarations.flatMap((d) => [...d.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
    expect(used.filter((v) => !known.has(v))).toEqual([]);
  });
});

describe("JS sequencing delays", () => {
  it("keeps the XP float's removal in step with its animation", () => {
    expect(QUIZ_TIMING_MS.xpFloat).toBe(QUIZ_DURATION_MS.float);
  });

  it("holds the sizes the prototype's code writes", () => {
    expect(QUIZ_TIMING_MS.screenSwap).toBe(230);
    expect(QUIZ_TIMING_MS.slideOut).toBe(190);
    expect(QUIZ_TIMING_MS.buildStep).toBe(1400);
  });
});
