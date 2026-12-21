/**
 * Journey #341 — shell screens fit their scrollport.
 *
 * Three screens used to size themselves by subtracting a magic constant from
 * `100vh`. That subtraction can only be right for ONE of the two shells:
 * `ShellFrame` renders either the side rail on a computer (its `<main>` fills
 * the framed panel) or, on a phone, the 56px `PhoneNav` bar above `<main>`
 * (so `<main>` is `100dvh - 56px`). It is also blind to the density
 * preference, which retunes the padding tokens of the very chrome being
 * subtracted.
 *
 * `<main data-testid="app-shell">` owns `overflow-y: auto` in both shells,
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

/** The two shells: the side rail (a computer) and the phone bar (≤767px). */
const SHELLS = [
  { name: "side rail", width: 1440, height: 900 },
  { name: "phone bar", width: 390, height: 844 },
] as const;

/**
 * Sub-pixel slack. Browser layout rounds fractional CSS pixels, so an exact
 * fit can read as ±1px; anything above that is real. The bug this journey
 * covers overshot by tens of pixels.
 */
const SLACK = 1;

/** Resize into a shell and reload, so the page mounts in it from the start. */
async function switchShell(page: Page, frame: (typeof SHELLS)[number]) {
  await page.setViewportSize({ width: frame.width, height: frame.height });
  await page.reload();
}

test("the gradebook adds no height beyond what its content needs, in both shells (#341)", async ({ page }) => {
  await page.goto("/gradebook");
  // Wait for the LOADED grid, not just the chrome. The transcript trigger
  // renders as soon as there is a user, while `loading` still swaps a
  // six-card skeleton in for the real grid — measuring that transient state
  // would make the assertion below depend on fetch timing.
  const grid = page.getByRole("grid", { name: "Courses" });
  await expect(grid).toBeVisible();

  for (const frame of SHELLS) {
    await switchShell(page, frame);
    await expect(grid).toBeVisible();
    const layout = frame.name;

    // Deliberately NOT "the page must not scroll": under the phone bar the scrollport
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
      `shell "${layout}": <main> is ${mainHeight}px but needs only ${needed}px ` +
        `(${available}px available, ${content}px of content) — ${mainHeight - needed}px is phantom`,
    ).toBeLessThanOrEqual(needed + SLACK);
    // And it must still FILL the space it was given, or `flex-grow` is broken.
    expect(
      mainHeight,
      `shell "${layout}": <main> is ${mainHeight}px and does not fill its ${available}px of space`,
    ).toBeGreaterThanOrEqual(available - SLACK);
  }
});
