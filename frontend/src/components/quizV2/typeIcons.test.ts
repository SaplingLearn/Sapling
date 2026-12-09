// @vitest-environment jsdom
/**
 * One glyph per question type, and the design's own (§4; handoff §4.4).
 *
 * The 26 type glyphs are NOT among the 29 icon files in `artPaths.ts`. The
 * handoff says so itself: "Many glyphs in the session are inline SVG paths
 * written straight into the markup (question-type icons in TYPES ...). Copy
 * those paths exactly." So the design's type-to-icon map is the `QT` object
 * in `Quiz Setup.dc.html`, and `typeIcons.ts` is its copy.
 *
 * `typeIconPath` falls back to a document glyph for a key it does not know,
 * which keeps a new type from leaving a hole in the picker but also means a
 * missing entry fails nothing. This is where it fails.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, it } from "vitest";

import { TYPE_ICONS, typeIconPath } from "./typeIcons";
import { RENDERERS, TYPE_COUNT } from "./types";

/** The catalog's keys, as the renderer registry holds them. That registry is
 *  pinned to the backend's list (`types/TypeE.test.tsx`). */
const CATALOG = Object.keys(RENDERERS);

const SETUP = resolve(__dirname, "../../../../docs/design/quiz-v2-reference/Quiz Setup.dc.html");

it("gives every catalog type an icon of its own", () => {
  expect(CATALOG).toHaveLength(TYPE_COUNT);
  const generic = typeIconPath("not_a_type");
  for (const key of CATALOG) {
    expect(TYPE_ICONS[key], key).toBeTruthy();
    expect(typeIconPath(key), key).not.toBe(generic);
  }
});

it("has no icon for a type the catalog does not serve", () => {
  expect(Object.keys(TYPE_ICONS).sort()).toEqual([...CATALOG].sort());
});

// The reference is design source kept in the repo, not something the app
// needs to run; with it gone there is nothing to compare against.
it.skipIf(!existsSync(SETUP))("draws each type with the design's own path", () => {
  const html = readFileSync(SETUP, "utf8");
  const start = html.indexOf("const QT = {");
  expect(start).toBeGreaterThan(-1);
  const block = html.slice(start, html.indexOf("};", start));
  // Each entry is `key: ["Display name", "path data"]`.
  const design = Object.fromEntries(
    [...block.matchAll(/(\w+): \["[^"]*", "([^"]*)"\]/g)].map(([, key, d]) => [key, d]),
  );
  expect(Object.keys(design)).toHaveLength(TYPE_COUNT);
  expect(TYPE_ICONS).toEqual(design);
});
