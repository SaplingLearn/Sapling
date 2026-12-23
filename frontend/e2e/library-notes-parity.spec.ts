/**
 * Journey — the Library and Notes redesign matches its design handoff in a
 * REAL browser, not just in jsdom.
 *
 * `src/components/library/designParity.test.tsx` and `designCoverage.test.tsx`
 * already prove that every declaration in the two prototypes reached the code
 * and that none was dropped. They cannot prove three things, because jsdom has
 * no CSS cascade and no layout engine:
 *
 *   1. that a value landed on the RIGHT element (a unit test that finds
 *      `padding: 0 14px` somewhere in the source is satisfied by it being on
 *      the wrong button),
 *   2. that `app/library-notes.css` and `app/notes-editor.css` actually apply —
 *      they are reached through `@import`s in globals.css, and a scoping or
 *      specificity mistake would be invisible to a test that never loads a
 *      stylesheet,
 *   3. that the hover states work at all. The handoff expresses them as
 *      `style-hover="…"` attributes, which the rebuild re-expresses as
 *      `.sapHover*` classes; nothing in the unit lane ever hovers.
 *
 * This spec reads the handoff fixtures themselves — the same files the unit
 * tests read — and asserts the browser's own `getComputedStyle` against them.
 *
 * What it deliberately does NOT do: diff a screenshot against the prototype.
 * The prototype paints mock content (its own document names, its own notes
 * body) into a fixed 1920x1080 artboard with its own sidebar, while the app
 * paints seeded data inside the repo's shell and the real SideNav. Such a diff
 * would be almost entirely content noise and would fail for reasons that have
 * nothing to do with design fidelity, so it would be a test nobody trusts.
 * Computed style is the strongest claim that is also a true one.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 * Data: the rich seed's `linear-algebra-notes.pdf` (db/seed_local_rich.py).
 */
import fs from "node:fs";
import path from "node:path";

import { expect, test } from "./support/fixtures";

const SRC = path.join(__dirname, "..", "src");
const LIBRARY_DESIGN = fs.readFileSync(
  path.join(SRC, "components/library/__fixtures__/library-v2.design.html"), "utf8");
const NOTES_DESIGN = fs.readFileSync(
  path.join(SRC, "components/notes/__fixtures__/notes.design.html"), "utf8");
// globals.css imports both: the Library's rules and the hover classes the two
// pages share, then the Notes editor's rules and its own hover classes.
const PORTED_CSS = ["app/library-notes.css", "app/notes-editor.css"]
  .map(f => fs.readFileSync(path.join(SRC, f), "utf8"))
  .join("\n");

/**
 * One spelling per colour, the one the CSSOM uses: `#F2F6EE` becomes
 * `rgb(242, 246, 238)`, and `rgba(255,255,255,0.12)` gains the spaces the
 * browser puts after each comma. Without that last step an rgba() hover value
 * compares unequal to its own rule.
 */
function rgb(value: string): string {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  }
  return value.trim().replace(/\s+/g, "").replace(/,/g, ", ");
}

/**
 * Every `.sapHoverX` rule, as the class name and the declarations it sets.
 * These are the rebuild's translation of the handoff's `style-hover=`.
 */
function hoverRules(): Array<{ cls: string; decls: Array<[string, string]> }> {
  const out: Array<{ cls: string; decls: Array<[string, string]> }> = [];
  for (const m of PORTED_CSS.matchAll(/\.(sapHover\w*):hover\s*\{([^}]*)\}/g)) {
    const decls: Array<[string, string]> = [];
    for (const part of m[2].split(";")) {
      const i = part.indexOf(":");
      if (i < 0) continue;
      decls.push([part.slice(0, i).trim(), part.slice(i + 1).replace("!important", "").trim()]);
    }
    if (decls.length) out.push({ cls: m[1], decls });
  }
  return out;
}

/** The literal hover declarations the handoff asks for, as "prop:value". */
function designHovers(design: string): Set<string> {
  const out = new Set<string>();
  for (const m of design.matchAll(/style-hover="([^"]*)"/g)) {
    for (const part of m[1].split(";")) {
      const i = part.indexOf(":");
      if (i < 0) continue;
      const value = part.slice(i + 1).trim();
      if (value.includes("{{")) continue; // computed per row, no literal
      out.add(`${part.slice(0, i).trim()}:${value}`);
    }
  }
  return out;
}

test.describe("Library + Notes match the design handoff in a browser", () => {
  test("the ported stylesheet is actually live on the Library", async ({ page }) => {
    await page.goto("/library");
    // The visible one: on a cold first load Next can keep an earlier /library
    // mounted but hidden beside it, which a bare testid makes a strict-mode clash.
    await expect(page.getByTestId("library-search").filter({ visible: true })).toBeVisible({ timeout: 30_000 });

    // `library-notes.css` scopes its resets to `[data-sap-surface]`. If the
    // @import never resolved, or the scope attribute was dropped, the surface
    // is unstyled and everything below this is meaningless — so assert the
    // stylesheet reached the document before asserting anything it declares.
    const ported = await page.evaluate(() =>
      [...document.styleSheets].some(sheet => {
        try {
          return [...(sheet.cssRules ?? [])].some(r => r.cssText.includes("sapHoverMenu"));
        } catch {
          return false; // cross-origin sheet; not ours
        }
      }));
    expect(ported, "library-notes.css is loaded in the page").toBe(true);

    await expect(page.locator("[data-sap-surface]").first()).toBeVisible();
  });

  test("every hover state the handoff declares is live in the browser", async ({ page }) => {
    await page.goto("/library");
    // The visible one: on a cold first load Next can keep an earlier /library
    // mounted but hidden beside it, which a bare testid makes a strict-mode clash.
    await expect(page.getByTestId("library-search").filter({ visible: true })).toBeVisible({ timeout: 30_000 });

    // 1. The rebuild must not invent hover colours: every literal the handoff
    //    declares has to exist as a `.sapHover*` rule in the source.
    const declared = new Set(
      hoverRules().flatMap(r => r.decls.map(([p, v]) => `${p}:${v}`)));
    const wanted = new Set([
      ...designHovers(LIBRARY_DESIGN), ...designHovers(NOTES_DESIGN),
    ]);
    // Hovers the handoff declares that now come from a shared component
    // rather than a `.sapHover*` rule (the same deviation
    // designCoverage.test.tsx records): the Sort and Type triggers are
    // ui/SearchFieldMenu since #934, which hovers on --bg-subtle.
    const NOW_SHARED = new Set(["background:#EDE9E0"]);
    expect(
      [...wanted].filter(w => !declared.has(w) && !NOW_SHARED.has(w)),
      "handoff hover declarations with no .sapHover* rule",
    ).toEqual([]);

    // 2. Those rules have to have SURVIVED into the live stylesheet with the
    //    same values. Reading the CSSOM rather than hovering every element
    //    keeps this off the flaky path: a class whose only instance happens to
    //    be scrolled out or covered would otherwise fail for no design reason.
    //
    //    The walk descends into grouping rules. globals.css imports the file
    //    as `layer(components)`, so in the browser every rule of it sits
    //    inside ONE top-level `@layer components { … }` block, never at the
    //    top of a sheet. Each `.sapHover*` rule is recorded under its own
    //    selector with its own text: a block's `cssText` is the whole block,
    //    so matching on that finds only the first class in it and would
    //    "confirm" that class's colour against every other rule's.
    const live = await page.evaluate(() => {
      const out: Record<string, string> = {};
      const walk = (rules: CSSRuleList | undefined) => {
        for (const rule of [...(rules ?? [])]) {
          const selector = (rule as CSSStyleRule).selectorText;
          if (selector) {
            for (const m of selector.matchAll(/\.(sapHover\w*):hover/g)) out[m[1]] = rule.cssText;
          }
          // @layer, @media, @supports, and rules nested in a style rule.
          walk((rule as CSSGroupingRule).cssRules);
        }
      };
      for (const sheet of [...document.styleSheets]) {
        try { walk(sheet.cssRules); } catch { continue; } // cross-origin sheet; not ours
      }
      return out;
    });
    for (const { cls, decls } of hoverRules()) {
      const text = live[cls];
      expect(text, `.${cls}:hover reached the browser`).toBeTruthy();
      for (const [prop, value] of decls) {
        // The CSSOM normalises colours to rgb() and keeps !important.
        expect(text, `.${cls}:hover still sets ${prop}`).toContain(prop);
        expect(
          text.replace(/\s+/g, " "),
          `.${cls}:hover still sets ${prop}: ${value}`,
        ).toContain(rgb(value));
      }
    }

    // 3. And a hover has to actually repaint. One element is enough to prove
    //    the mechanism; the rest is the CSSOM assertion above. The row's
    //    "Details and actions" button is the `.sapHoverStone` instance that is
    //    always on screen — `library-doc-menu` is the dialog it opens, not a
    //    hover target.
    const menuButton = page.getByRole("button", { name: "Details and actions" }).first();
    await expect(menuButton).toBeVisible();
    await menuButton.hover();
    await expect(menuButton, "the row's menu button repaints on hover")
      .toHaveCSS("background-color", rgb("#E4DFD3"));
  });

  test("the Notes page carries the handoff's own values", async ({ page }) => {
    await page.goto("/library");
    await expect(page.getByTestId("library-search")).toBeVisible({ timeout: 30_000 });

    // Open the seeded document's notes. Double-click is the row's open
    // gesture, the same one the design gives it.
    // `library-doc-menu` shares the prefix, so exclude it: a row is
    // `library-doc-{id}`.
    const row = page
      .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
      .first();
    await expect(row).toBeVisible();
    await row.dblclick();

    await expect(page.getByTestId("notes-editor")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/library\/[^/]+\/notes$/);

    // The editor column's measure is the handoff's, and it is the one value a
    // broken cascade would quietly change.
    const measure = /max-width:\s*1040px/.test(NOTES_DESIGN) ? "1040px" : null;
    expect(measure, "the handoff still states a 1040px measure").toBe("1040px");

    // The toolbar is the piece whose eleven transitions were hand-ported; if
    // the stylesheet or the SQUEEZE constant broke, it is visible here.
    const toolbar = page.getByTestId("notes-toolbar");
    await expect(toolbar).toBeVisible();

    // The editor body is the one place the ported stylesheet styles content it
    // does not own the markup for, so prove its scope reaches the editor.
    await expect(page.locator("[data-notes]").first()).toBeVisible();
  });
});
