/**
 * Journey — the framed shell.
 *
 * On desktop the page is one rounded panel 8px inside
 * the window, the nav is the 64px rail, and opening the nav floats it over
 * the page without moving or resizing the page. Under the phone breakpoint
 * nothing changes. Geometry, deliberately: the frame IS layout.
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_ACTIVE } from "./support/stack";

const USER_ADMIN = "rich-user-admin"; // seeded with the admin role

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
    const rootEl = document.querySelector("[data-shell-frame]");
    const navEl = document.querySelector("[data-app-sidenav]");
    const panelEl = document.querySelector("[data-shell-panel]");
    const panelStyle = panelEl ? getComputedStyle(panelEl) : null;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      framed: !!document.querySelector("[data-shell-frame]"),
      panel: rect(document.querySelector("[data-shell-panel]")),
      main: rect(main),
      nav: rect(document.querySelector("[data-app-sidenav]")),
      corners: panelStyle
        ? [panelStyle.borderTopLeftRadius, panelStyle.borderTopRightRadius, panelStyle.borderBottomRightRadius, panelStyle.borderBottomLeftRadius]
        : [],
      frameColour: rootEl ? getComputedStyle(rootEl).backgroundColor : null,
      navColour: navEl ? getComputedStyle(navEl).backgroundColor : null,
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

/** The frame, measured: the panel's four insets, its four rounded corners, the frame's colour, no overflow. */
async function expectFramed(page: Page, at: string) {
  await expect(page.locator("[data-shell-frame]"), `${at}: framed`).toBeVisible();
  const b = await boxes(page);
  expect(b.panel, at).not.toBeNull();
  expect(Math.abs(b.panel!.left - RAIL), `${at}: the panel starts at the rail`).toBeLessThanOrEqual(SLACK);
  expect(Math.abs(b.panel!.top - INSET), `${at}: top inset`).toBeLessThanOrEqual(SLACK);
  expect(Math.abs(b.vw - b.panel!.right - INSET), `${at}: right inset`).toBeLessThanOrEqual(SLACK);
  expect(Math.abs(b.vh - b.panel!.bottom - INSET), `${at}: bottom inset`).toBeLessThanOrEqual(SLACK);
  expect(b.corners, `${at}: all four corners are rounded`).toEqual(["10px", "10px", "10px", "10px"]);
  expect(b.frameColour, `${at}: the frame is the nav's colour`).toBe(b.navColour);
  expect(b.pageOverflowX, `${at}: the window never scrolls sideways`).toBeLessThanOrEqual(SLACK);
  expect(b.pageOverflowY, `${at}: the window never scrolls; <main> does`).toBeLessThanOrEqual(SLACK);
  expect(b.mainOverflowX, `${at}: the page never scrolls sideways`).toBeLessThanOrEqual(SLACK);
}

test("the page is a panel 8px inside the window at every desktop size, and nothing overflows", async ({ page }) => {
  for (const { w, h } of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    for (const route of ["/dashboard", "/calendar"]) {
      await page.goto(route);
      await expectFramed(page, `${route} at ${w}×${h}`);
    }
  }
});

/**
 * Every page under `src/app/(shell)`, read off the folder, so a screen added
 * later is measured without anyone remembering to list it here.
 */
function shellRoutes(): string[] {
  const root = path.join(__dirname, "..", "src", "app", "(shell)");
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else if (entry.name === "page.tsx") {
        // a route group, `(hub)`, names a folder, never a URL segment
        const segments = path.relative(root, dir).split(path.sep).filter((s) => s && !/^\(.+\)$/.test(s));
        routes.push(`/${segments.join("/")}`);
      }
    }
  };
  walk(root);
  return routes.sort();
}

/** A value for each dynamic segment. The frame is the shell's, so a page's own "not found" state is framed too. */
const PARAMS: Record<string, string> = {
  "[courseId]": "rich-course-cs101",
  "[userId]": USER_ACTIVE,
  "[guideId]": "rich-guide-cs-f25-mid",
  "[docId]": "rich-doc-bio-studyguide",
  "[attemptId]": "00000000-0000-4000-8000-000000000000", // no such quiz session: its own "not found", framed
};

test("every signed-in screen is in the frame", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const adminContext = await browser.newContext({ storageState: await mintStorageState(USER_ADMIN, "Ada Admin") });
  const adminPage = await adminContext.newPage();

  const routes = shellRoutes();
  // The folder was read: the nav's own destinations are among its pages.
  expect(routes).toEqual(expect.arrayContaining(["/dashboard", "/calendar", "/learn", "/study"]));

  for (const route of routes) {
    const url = route.replace(/\[[^\]]+\]/g, (segment) => {
      expect(PARAMS[segment], `add a value for ${segment} to PARAMS`).toBeTruthy();
      return PARAMS[segment];
    });
    // The admin console answers a student with a refusal inside the same shell; an admin sees the console itself.
    const tab = route.startsWith("/admin") ? adminPage : page;
    await tab.setViewportSize({ width: 1280, height: 720 });
    await tab.goto(`${FRONTEND_URL}${url}`);
    await expect(tab.getByTestId("app-shell"), `${route}: the shell mounted`).toBeVisible();
    await expectFramed(tab, route);
  }
  await adminContext.close();
});

test("the nav opens over the page, which keeps its place and size; Escape and a press outside close it", async ({ page }) => {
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
  expect(await nav.evaluate((el) => getComputedStyle(el).boxShadow), "no shadow on the frame around it").toBe("none");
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

test("hovering the rail opens it over the page; moving off closes it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/dashboard");
  const nav = page.locator("[data-app-sidenav]");
  await expect(nav).toHaveAttribute("data-floating", "closed");
  await page.mouse.move(600, 300);
  const before = await boxes(page);

  await nav.hover();
  await expect(nav).toHaveAttribute("data-floating", "open");
  await expect.poll(async () => Math.round((await boxes(page)).nav!.width)).toBe(200);
  expect((await boxes(page)).panel, "the page did not move or resize").toEqual(before.panel);

  await page.mouse.move(600, 300);
  await expect(nav).toHaveAttribute("data-floating", "closed");
});

test("on a phone: today's shell, no frame", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByTestId("app-shell")).toBeVisible();
  // The server has no viewport, so the first paint is the desktop shell
  // (useIsMobile's server snapshot); the phone shell replaces it once React
  // hydrates. Wait for that instead of measuring the first paint.
  await expect(page.locator("[data-shell-frame]")).toHaveCount(0);
  expect((await boxes(page)).framed).toBe(false);
});
