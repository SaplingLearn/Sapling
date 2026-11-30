/**
 * Journey — the framed shell (`shell_frame`).
 *
 * On for one student: on desktop the page is one rounded panel 8px inside
 * the window, the nav is the 64px rail, and opening the nav floats it over
 * the page without moving or resizing the page. Under the phone breakpoint
 * nothing changes. Geometry, deliberately: the frame IS layout.
 */
import type { Page } from "@playwright/test";

import { setUserFlag } from "./support/db";
import { expect, test } from "./support/fixtures";
import { USER_ACTIVE } from "./support/stack";

/** Sub-pixel slack: layout rounds fractional CSS pixels. */
const SLACK = 1;
const INSET = 8;
const RAIL = 64;

async function boxes(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const main = document.querySelector('[data-testid="app-shell"]');
    const de = document.documentElement;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      framed: !!document.querySelector("[data-shell-frame]"),
      panel: rect(document.querySelector("[data-shell-panel]")),
      main: rect(main),
      nav: rect(document.querySelector("[data-app-sidenav]")),
      pageOverflowX: de.scrollWidth - de.clientWidth,
      pageOverflowY: de.scrollHeight - de.clientHeight,
      mainOverflowX: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
}

const SIZES = [
  { w: 1920, h: 1080 }, // full screen
  { w: 1280, h: 720 },
  { w: 800, h: 600 }, // a small window
  { w: 1280, h: 480 }, // a short one
];

test("shell_frame on: the page is a panel 8px inside the window at every desktop size, and nothing overflows", async ({ page }) => {
  await setUserFlag("shell_frame", USER_ACTIVE, "on");
  for (const { w, h } of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    for (const path of ["/dashboard", "/tree", "/calendar"]) {
      await page.goto(path);
      await expect(page.locator("[data-shell-frame]")).toBeVisible();
      const b = await boxes(page);
      const at = `${path} at ${w}×${h}`;
      expect(b.panel, at).not.toBeNull();
      expect(Math.abs(b.panel!.left - RAIL), `${at}: the panel starts at the rail`).toBeLessThanOrEqual(SLACK);
      expect(Math.abs(b.panel!.top - INSET), `${at}: top inset`).toBeLessThanOrEqual(SLACK);
      expect(Math.abs(b.vw - b.panel!.right - INSET), `${at}: right inset`).toBeLessThanOrEqual(SLACK);
      expect(Math.abs(b.vh - b.panel!.bottom - INSET), `${at}: bottom inset`).toBeLessThanOrEqual(SLACK);
      expect(b.pageOverflowX, `${at}: the window never scrolls sideways`).toBeLessThanOrEqual(SLACK);
      expect(b.pageOverflowY, `${at}: the window never scrolls; <main> does`).toBeLessThanOrEqual(SLACK);
      expect(b.mainOverflowX, `${at}: the page never scrolls sideways`).toBeLessThanOrEqual(SLACK);
    }
  }
});

test("shell_frame on: the nav opens over the page, which keeps its place and size; Escape and a press outside close it", async ({ page }) => {
  await setUserFlag("shell_frame", USER_ACTIVE, "on");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/dashboard");
  const nav = page.locator("[data-app-sidenav]");
  await expect(nav).toHaveAttribute("data-floating", "closed");
  const before = await boxes(page);

  const expand = page.getByRole("button", { name: "Expand sidebar" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await expect(nav).toHaveAttribute("data-floating", "open");
  await expect(page.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute("aria-expanded", "true");
  // the open nav is 200px wide; wait out its width transition before measuring
  await expect.poll(async () => Math.round((await boxes(page)).nav!.width)).toBe(200);
  const open = await boxes(page);
  expect(open.panel, "the page did not move or resize").toEqual(before.panel);
  expect(Math.abs(open.nav!.left - INSET), "the open nav floats 8px inside the window").toBeLessThanOrEqual(SLACK);
  expect(Math.abs(open.nav!.top - INSET)).toBeLessThanOrEqual(SLACK);
  expect(open.nav!.right, "it lies over the page").toBeGreaterThan(open.panel!.left);

  await page.keyboard.press("Escape");
  await expect(nav).toHaveAttribute("data-floating", "closed");
  await expect(expand).toBeFocused();

  await expand.click();
  await expect(nav).toHaveAttribute("data-floating", "open");
  await page.getByTestId("app-shell").click({ position: { x: 600, y: 300 } });
  await expect(nav).toHaveAttribute("data-floating", "closed");

  // Escape closes it with focus in the page, too
  await expand.click();
  await expect(nav).toHaveAttribute("data-floating", "open");
  await page.getByTestId("app-shell").focus();
  await page.keyboard.press("Escape");
  await expect(nav).toHaveAttribute("data-floating", "closed");

  // a destination closes it, and coming back does not reopen it
  await expand.click();
  await nav.getByTestId("nav-link-calendar").click();
  await expect(page).toHaveURL(/\/calendar/);
  await expect(nav).toHaveAttribute("data-floating", "closed");
  await nav.getByTestId("nav-link-dashboard").click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(nav).toHaveAttribute("data-floating", "closed");
});

test("shell_frame on, on a phone: today's shell, no frame; and off: no frame on desktop either", async ({ page }) => {
  await setUserFlag("shell_frame", USER_ACTIVE, "on");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  expect((await boxes(page)).framed).toBe(false);

  await setUserFlag("shell_frame", USER_ACTIVE, "off");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/dashboard");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  // A reload starts from this browser's last-known flags (so a framed student
  // never sees the plain shell flash by); the fresh read then switches it off.
  await expect(page.locator("[data-shell-frame]")).toHaveCount(0);
  const b = await boxes(page);
  expect(b.framed).toBe(false);
  expect(b.main!.top, "the plain shell's page starts at the window's top").toBeLessThanOrEqual(SLACK);
  await expect(page.locator("[data-sidenav-slot]")).toHaveCount(0);
});
