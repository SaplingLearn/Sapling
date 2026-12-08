/**
 * A disabled control is muted with colour tokens, never with opacity (owner,
 * 2026-12-06): an opacity fades its text and marks together, and the shared
 * button's old 0.55 put a primary's label at 2.6:1. The shared `.btn` rule
 * gives every variant --ink-400 lettering (3.34:1 on its --bg-subtle fill),
 * and no stylesheet or Tailwind variant may dim a disabled control with
 * opacity instead.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readAppCss } from "@/test-utils/appCss";

const SRC = path.resolve(__dirname, "..");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const rel = (f: string) => path.relative(SRC, f).split(path.sep).join("/");

/** `{ selector, body }` per rule, comments blanked; nested at-rules are flattened. */
function rules(css: string) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...text.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, " "), body: m[2] }));
}
const DISABLED = /:disabled|\[aria-disabled|\[data-disabled/;
const isDisabledRule = (selector: string) => DISABLED.test(selector.replace(/:not\([^)]*\)/g, ""));
/** An opacity below 1 (resetting one to 1 is fine). */
const FADES = /(?:^|[;\s])opacity\s*:(?!\s*1(?:\.0+)?\s*(?:;|$|!))/;

describe("the shared disabled button", () => {
  const btn = rules(readAppCss()).filter((r) => r.selector.split(",").some((s) => /^\.btn(:disabled|\[aria-disabled="true"\])$/.test(s.trim())));

  it("mutes every variant with --ink-400 on --bg-subtle, for :disabled and aria-disabled", () => {
    expect(btn).toHaveLength(1);
    const [rule] = btn;
    expect(rule.selector).toContain(".btn:disabled");
    expect(rule.selector).toContain('.btn[aria-disabled="true"]');
    expect(rule.body).toMatch(/color:\s*var\(--ink-400\)/);
    expect(rule.body).toMatch(/background:\s*var\(--bg-subtle\)/);
    expect(rule.body).not.toMatch(/opacity/);
  });
});

describe("no disabled control fades", () => {
  it("in any stylesheet", () => {
    const hits = walk(SRC)
      .filter((f) => f.endsWith(".css"))
      .flatMap((f) => rules(fs.readFileSync(f, "utf8")).filter((r) => isDisabledRule(r.selector) && FADES.test(r.body)).map((r) => `${rel(f)}: ${r.selector}`));
    expect(hits).toEqual([]);
  });

  it("in any Tailwind disabled variant", () => {
    const hits = walk(SRC)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
      .flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/(?:aria-disabled|disabled|data-\[disabled\]|group-disabled|peer-disabled):opacity-\d+/g)].map((m) => `${rel(f)}: ${m[0]}`));
    expect(hits).toEqual([]);
  });
});
