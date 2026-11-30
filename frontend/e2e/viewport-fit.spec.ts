/**
 * Journey #341 — shell screens fit their scrollport.
 *
 * Three screens used to size themselves by subtracting a magic constant from
 * `100vh`. That subtraction can only be right for ONE of the two shell
 * layouts: `ShellFrame` renders either a sidebar (its `<main>` is the full
 * `100dvh`) or a horizontal `TopNav` above `<main>` (so `<main>` is
 * `100dvh - 56px`). It is also blind to the density preference, which retunes
 * the padding tokens of the very chrome being subtracted.
 *
 * `<main data-testid="app-shell">` owns `overflow-y: auto` in both layouts,
 * so it — not `<body>` — is the scrollport every assertion here measures
 * against.
 *
 * (The /tree canvas check that lived here went with the Tree page, #950.)
 *
 * Geometry, deliberately: these are the /gradebook properties that ARE about
 * layout, which is why they live here and not in gradebook.spec.ts (which
 * declares itself data-only and reads no x/y).
 */
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";

/** Mirrors LAYOUT_STORAGE_KEY / LayoutPref in frontend/src/lib/useLayoutPref.ts. */
const LAYOUT_KEY = "sapling_layout";
const LAYOUTS = ["sidebar", "topnav"] as const;

/**
 * Sub-pixel slack. Browser layout rounds fractional CSS pixels, so an exact
 * fit can read as ±1px; anything above that is real. The bug this journey
 * covers overshot by tens of pixels.
 */
const SLACK = 1;

/** Switch the client-only layout preference and reload into it. */
async function switchLayout(page: Page, layout: (typeof LAYOUTS)[number]) {
  await page.evaluate(
    ([key, value]) => window.localStorage.setItem(key, value),
    [LAYOUT_KEY, layout] as const,
  );
  await page.reload();
}

test("the gradebook adds no height beyond what its content needs, in both layouts (#341)", async ({ page }) => {
  await page.goto("/gradebook");
  // Wait for the LOADED grid, not just the chrome. The transcript trigger
  // renders as soon as there is a user, while `loading` still swaps a
  // six-card skeleton in for the real grid — measuring that transient state
  // would make the assertion below depend on fetch timing.
  const grid = page.getByRole("grid", { name: "Courses" });
  await expect(grid).toBeVisible();

  for (const layout of LAYOUTS) {
    await switchLayout(page, layout);
    await expect(grid).toBeVisible();

    // Deliberately NOT "the page must not scroll": at topnav the scrollport
    // is 56px shorter, and the seeded gradebook's content genuinely needs
    // more than that — scrolling is the correct answer there. What the fix
    // guarantees is narrower and checkable: the container contributes no
    // height of its OWN beyond what it was given or what its content needs.
    const box = await page.evaluate(() => {
      const shell = document.querySelector('[data-testid="app-shell"]');
      const main = shell?.querySelector("main");
      if (!shell || !main) return null;
      const s = shell.getBoundingClientRect();
      const m = main.getBoundingClientRect();

      // The content's natural height has to be measured from the CHILDREN.
      // `main.scrollHeight` is useless here: it is floored at the element's
      // own client height, so it would grow to match any phantom height and
      // the assertion below could never fail.
      const cs = getComputedStyle(main);
      let bottom = m.top;
      for (const child of Array.from(main.children)) {
        const childStyle = getComputedStyle(child);
        // Fixed and absolute children are out of flow.
        if (childStyle.position === "fixed" || childStyle.position === "absolute") continue;
        // A trailing margin-bottom adds to the parent's height without
        // appearing in any child's bounding rect, so count it explicitly.
        bottom = Math.max(
          bottom,
          child.getBoundingClientRect().bottom + parseFloat(childStyle.marginBottom || "0"),
        );
      }
      return {
        mainHeight: Math.round(m.height),
        // Space from the screen's <main> down to the scrollport's bottom.
        available: Math.round(s.height - (m.top - s.top)),
        content: Math.round(bottom - m.top + parseFloat(cs.paddingBottom || "0")),
      };
    });
    expect(box, "the gradebook screen should render its own <main>").not.toBeNull();

    const { mainHeight, available, content } = box!;
    const needed = Math.max(available, content);
    // The bug: `minHeight: calc(100vh - var(--row-h))` subtracted a DENSITY
    // token (40/34/48px) as if it were a nav height, so the box was taller
    // than both the space it had AND its content — pure phantom height. On
    // the unfixed build that surfaced as exactly 40px of spurious scroll at
    // the default density, which is `--row-h` to the pixel.
    expect(
      mainHeight,
      `layout "${layout}": <main> is ${mainHeight}px but needs only ${needed}px ` +
        `(${available}px available, ${content}px of content) — ${mainHeight - needed}px is phantom`,
    ).toBeLessThanOrEqual(needed + SLACK);
    // And it must still FILL the space it was given, or `flex-grow` is broken.
    expect(
      mainHeight,
      `layout "${layout}": <main> is ${mainHeight}px and does not fill its ${available}px of space`,
    ).toBeGreaterThanOrEqual(available - SLACK);
  }
});
