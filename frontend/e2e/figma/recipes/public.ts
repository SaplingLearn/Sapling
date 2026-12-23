/**
 * 05 — landing + public pages (docs/figma/inventory/05-public-pages.md).
 *
 * Every recipe runs signed out (`persona: "public"`).
 */
import { expect, type Page } from "@playwright/test";

import { hold, mockError, mockJson, text } from "../helpers";
import type { Recipe, RecipeBook } from "../types";

const T = 30_000;
const SUBSCRIBE = "/api/newsletter/subscribe";

// ── landing helpers ──────────────────────────────────────────────────────

/** Load `/` and wait out the intro overlay + hero scramble. */
async function openLanding(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: T });
  await text(page, "Grow Your Knowledge");
  // overlay drops from the tree 900ms after the hero mounts
  await page.waitForTimeout(1_500);
}

/** Scroll a landing section's top into view. */
async function toSection(page: Page, sel: string, offset = 0): Promise<void> {
  await page.evaluate(
    ({ sel, offset }) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`${sel} missing`);
      window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + offset);
    },
    { sel, offset },
  );
  // the section's entrance settles
  await page.waitForTimeout(1_500);
}

async function openBeta(page: Page): Promise<void> {
  await openLanding(page);
  await page.getByRole("button", { name: /Join the beta/ }).first().click();
  await expect(page.locator(".ld-betacard")).toBeVisible({ timeout: T });
  await page.waitForTimeout(500);
}

async function betaSubmit(page: Page, email: string): Promise<void> {
  await page.locator(".ld-betainput").fill(email);
  await page.locator(".ld-betasubmit").click();
}

/**
 * Stub the Google popup and record each sign-in BroadcastChannel name, so a
 * recipe can hold "waiting" with no real window and answer it in-page.
 */
async function stubSignInPopup(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __bcNames: string[] };
    w.__bcNames = [];
    const Orig = window.BroadcastChannel;
    window.BroadcastChannel = class extends Orig {
      constructor(name: string) {
        super(name);
        w.__bcNames.push(name);
      }
    };
    window.open = (() => ({ closed: false, focus() {}, close() {} })) as unknown as typeof window.open;
  });
}

async function signInWaiting(page: Page): Promise<void> {
  await stubSignInPopup(page);
  await openLanding(page);
  await page.locator(".ld-nav-signin").click();
  await expect(page.getByTestId("signin-modal")).toBeVisible({ timeout: T });
  await page.getByTestId("signin-google-button").click();
  await expect(page.getByTestId("signin-google-button")).toHaveText(/Waiting for Google/, { timeout: T });
}

const SIGNIN_ERRORS: Record<string, RegExp> = {
  not_approved: /pending approval/,
  signin_failed: /Sign-in failed/,
  session_expired: /session has expired/,
  oauth_denied: /Sign-in was cancelled/,
  env_misconfig: /misconfigured/,
  revoked: /access has been revoked/,
  google_not_configured: /not configured on the server/,
  unknown: /Something went wrong\. Please try again/,
};

function signInError(code: string): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      await signInWaiting(page);
      await page.evaluate((error) => {
        const names = (window as unknown as { __bcNames: string[] }).__bcNames;
        const name = names.filter((n) => n.startsWith("sapling_signin:")).pop();
        if (!name) throw new Error("no sign-in channel opened");
        const ch = new BroadcastChannel(name);
        ch.postMessage({ type: "sapling_signin", success: false, error });
        setTimeout(() => ch.close(), 500);
      }, code);
      await expect(page.getByTestId("signin-error")).toHaveText(SIGNIN_ERRORS[code], { timeout: T });
      await expect(page.getByTestId("signin-google-button")).toHaveText(/Continue with Google/);
    },
  };
}

// ── companion helpers ────────────────────────────────────────────────────

async function openCompanion(page: Page, path: string, h1: string | RegExp): Promise<void> {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("main h1").first()).toHaveText(h1, { timeout: T });
  await page.waitForTimeout(1_600); // the staggered fadeUp entrances
}

function page404(path: string): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      const res = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(res?.status()).toBe(404);
      await text(page, /could not be found/i);
    },
  };
}

function galleryFilter(label: string, n: number): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/gallery", "Gallery");
      await page.getByRole("button", { name: label, exact: true }).click();
      await page.waitForTimeout(1_200);
      await expect(page.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("main figure")).toHaveCount(n, { timeout: T });
    },
  };
}

const NEWS_CARDS = 'main a[href^="/news/"]';

function newsFilter(label: string, n: number): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/news", "News");
      await page.getByTestId("news-category").click();
      await page.getByRole("menuitemradio", { name: label }).click();
      await expect(page.getByTestId("news-category")).toHaveAccessibleName(`Category: ${label}`, { timeout: T });
      await expect(page.locator(NEWS_CARDS)).toHaveCount(n, { timeout: T });
      await page.waitForTimeout(600);
    },
  };
}

function article(slug: string): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      await page.goto(`/news/${slug}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("link", { name: /The Journal/ }).first()).toBeVisible({ timeout: T });
      await expect(page.locator("main h1")).toBeVisible({ timeout: T });
      await expect(page.locator("main article")).toBeVisible({ timeout: T });
      await page.waitForTimeout(1_200); // hero image / motif paint
    },
  };
}

const WIKI_LINKS = 'nav[aria-label="Contents"] a';

async function openWiki(page: Page): Promise<void> {
  await openCompanion(page, "/wiki", "Wiki");
}

function landingAt(sel: string, check: (page: Page) => Promise<void>, offset = 0): Recipe {
  return {
    persona: "public",
    run: async (page) => {
      await openLanding(page);
      await toSection(page, sel, offset);
      await check(page);
    },
  };
}

// ── the book ─────────────────────────────────────────────────────────────

export const RECIPES_PUBLIC: RecipeBook = {
  // ═══ landing: intro, hero, nav ═══
  "landing/intro-loading": {
    persona: "public",
    run: async (page) => {
      // hold the overlay: drop the one 1900ms timer (INTRO_MS) that mounts the hero
      await page.addInitScript(() => {
        const orig = window.setTimeout;
        window.setTimeout = ((handler: TimerHandler, ms?: number, ...args: unknown[]) =>
          ms === 1900 ? 0 : orig(handler, ms, ...args)) as typeof window.setTimeout;
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Loading", { exact: true })).toBeVisible({ timeout: T });
      await text(page, /^100$/); // the counter tops out while held
      await page.waitForTimeout(1_000); // the sprout finishes growing (2.4s)
      await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "0"); // the hero has not risen
    },
  },
  "landing/hero-rest": {
    persona: "public",
    run: async (page) => {
      await openLanding(page);
      await expect(page.getByRole("button", { name: /Join the beta/ }).first()).toBeVisible();
    },
  },

  // ═══ closing ═══
  "landing/cta": landingAt("#cta", async (page) => {
    await expect(page.locator("#cta h2")).toContainText("Ready to", { timeout: T });
    await expect(page.locator("#cta button")).toBeVisible();
  }, -60),
  "landing/footer": {
    persona: "public",
    run: async (page) => {
      await openLanding(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(1_500);
      await expect(page.locator(".ld-footer")).toBeInViewport({ timeout: T });
      await expect(page.locator(".ld-footer").getByRole("link", { name: "Privacy Policy" })).toBeVisible();
    },
  },

  // ═══ beta modal ═══
  "landing/beta-modal-form": {
    persona: "public",
    run: async (page) => {
      await openBeta(page);
      await expect(page.getByRole("dialog")).toContainText("Join the");
      await expect(page.locator(".ld-betasubmit")).toHaveText(/Join the waitlist/);
    },
  },
  "landing/beta-modal-validation": {
    persona: "public",
    run: async (page) => {
      await openBeta(page);
      await betaSubmit(page, "abc");
      await expect(page.locator(".ld-betacard [role=alert]")).toHaveText(/Enter a valid email/, { timeout: T });
    },
  },
  "landing/beta-modal-submitting": {
    persona: "public",
    run: async (page) => {
      await hold(page, SUBSCRIBE, "POST");
      await openBeta(page);
      await betaSubmit(page, "figma.capture@example.com");
      await expect(page.locator(".ld-betasubmit")).toHaveText(/Joining…/, { timeout: T });
    },
  },
  "landing/beta-modal-error": {
    persona: "public",
    run: async (page) => {
      await mockError(page, SUBSCRIBE, 500, "Internal Server Error", "POST");
      await openBeta(page);
      await betaSubmit(page, "figma.capture@example.com");
      await expect(page.locator(".ld-betacard [role=alert]")).toBeVisible({ timeout: T });
      await expect(page.locator(".ld-betasubmit")).toHaveText(/Join the waitlist/);
    },
  },
  "landing/beta-modal-success": {
    persona: "public",
    run: async (page) => {
      await mockJson(page, SUBSCRIBE, { ok: true }, { method: "POST" });
      await openBeta(page);
      await betaSubmit(page, "figma.capture@example.com");
      await expect(page.getByRole("dialog")).toContainText(/on the\s*waitlist/, { timeout: T });
    },
  },

  // ═══ sign-in modal ═══
  "landing/signin-modal-idle": {
    persona: "public",
    run: async (page) => {
      await openLanding(page);
      await page.locator(".ld-nav-signin").click();
      await expect(page.getByTestId("signin-modal")).toBeVisible({ timeout: T });
      await expect(page.getByTestId("signin-google-button")).toHaveText(/Continue with Google/);
      await page.waitForTimeout(400);
    },
  },
  "landing/signin-modal-waiting": {
    persona: "public",
    run: async (page) => {
      await signInWaiting(page);
      await expect(page.getByTestId("signin-cancel")).toBeVisible();
    },
  },
  ...Object.fromEntries(
    Object.keys(SIGNIN_ERRORS).map((code) => [`landing/signin-modal-error-${code}`, signInError(code)]),
  ),

  // ═══ companion shell ═══
  "shell/header": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/about", "About Sapling");
      const header = page.locator("header").first();
      await expect(header.getByRole("link", { name: "Sign In" })).toBeVisible();
      await expect(header.getByRole("link", { name: "Get Started" })).toBeVisible();
    },
  },
  "shell/footer": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/about", "About Sapling");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(600);
      await expect(page.locator('footer a[aria-current="page"]')).toBeInViewport({ timeout: T });
      await expect(page.locator("footer").getByRole("link", { name: "Careers" })).toBeVisible();
    },
  },

  // ═══ about / careers ═══
  "about/default": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/about", "About Sapling");
      await text(page, /Meet the team/);
    },
  },
  "careers/not-hiring": {
    persona: "public",
    run: async (page) => {
      await page.goto("/careers", { waitUntil: "domcontentloaded" });
      await text(page, "Not hiring right now");
      await page.waitForTimeout(1_600);
    },
  },
  "careers-slug/404": page404("/careers/definitely-not-a-job"),

  // ═══ /faq ═══
  "faq/default": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/faq", "Questions we get");
      await expect(page.locator('button[data-faq="0"]')).toHaveAttribute("aria-expanded", "true");
    },
  },
  // n = 5 (an item in the second group)
  "faq/item-n-open": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/faq", "Questions we get");
      await page.locator('button[data-faq="5"]').click();
      await page.waitForTimeout(600);
      await expect(page.locator('button[data-faq="5"]')).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator('button[data-faq="0"]')).toHaveAttribute("aria-expanded", "false");
    },
  },
  "faq/all-closed": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/faq", "Questions we get");
      await page.locator('button[data-faq="0"]').click();
      await page.waitForTimeout(600);
      await expect(page.locator('button[data-faq][aria-expanded="true"]')).toHaveCount(0);
    },
  },

  // ═══ /gallery ═══
  "gallery/all": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/gallery", "Gallery");
      await expect(page.locator("main figure")).toHaveCount(12);
      await expect(page.getByRole("button", { name: "All screens", exact: true })).toHaveAttribute("aria-pressed", "true");
    },
  },
  "gallery/filter-learn": galleryFilter("Learn", 3),
  "gallery/filter-study": galleryFilter("Study", 4),
  "gallery/filter-together": galleryFilter("Together", 2),
  "gallery/filter-semester": galleryFilter("Semester", 3),
  "gallery/lightbox-open": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/gallery", "Gallery");
      await page.locator('button[aria-label^="Expand "]').first().click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: T });
      await page.waitForTimeout(700);
      await expect(page.getByRole("dialog").getByRole("button", { name: "Close" })).toBeVisible();
    },
  },

  // ═══ /news ═══
  "news/default": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/news", "News");
      await expect(page.locator(NEWS_CARDS)).toHaveCount(7);
    },
  },
  "news/search-typing": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/news", "News");
      await page.getByRole("searchbox", { name: "Search posts" }).fill("graph");
      await expect(page.getByRole("button", { name: "Clear search" })).toBeVisible();
      await expect.poll(() => page.locator(NEWS_CARDS).count(), { timeout: T }).toBeLessThan(7);
      await expect(page.locator(NEWS_CARDS).first()).toBeVisible();
    },
  },
  "news/menu-open": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/news", "News");
      await page.getByTestId("news-category").click();
      await expect(page.getByRole("menu", { name: "Category" })).toBeVisible({ timeout: T });
      await expect(page.getByRole("menuitemradio")).toHaveCount(5);
    },
  },
  "news/filter-release": newsFilter("Releases", 2),
  "news/filter-product": newsFilter("Product", 2),
  "news/filter-perspective": newsFilter("Perspective", 2),
  "news/filter-founding": newsFilter("Founding", 1),
  "news/empty": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/news", "News");
      await page.getByRole("searchbox", { name: "Search posts" }).fill("zzqxv");
      await text(page, /Nothing matches/);
      await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
      await expect(page.locator(NEWS_CARDS)).toHaveCount(0);
    },
  },

  // ═══ /news/[slug] ═══
  "news-slug/article-photo": article("why-we-built-sapling"),
  "news-slug/article-motif-canopy": article("the-map-we-keep-for-ourselves"),
  "news-slug/article-motif-graph": article("how-the-knowledge-graph-works"),
  "news-slug/article-motif-teachback": article("teachback-is-live"),
  "news-slug/article-motif-spacing": article("what-spacing-actually-buys-you"),
  "news-slug/article-motif-syllabus": article("syllabus-to-semester-in-one-upload"),
  "news-slug/404": page404("/news/definitely-not-a-post"),

  // ═══ legal ═══
  "privacy/default": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/privacy", /Privacy/);
      await expect(page.locator("main h2").first()).toBeVisible();
    },
  },
  "terms/default": {
    persona: "public",
    run: async (page) => {
      await openCompanion(page, "/terms", "Terms of Service");
      await expect(page.locator("main h2").first()).toBeVisible();
    },
  },

  // ═══ /wiki ═══
  "wiki/default": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      await expect(page.locator(WIKI_LINKS)).toHaveCount(18);
    },
  },
  "wiki/scrollspy-section-x": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      await page.locator("#flashcards").evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.waitForTimeout(800);
      await expect(page.locator(`${WIKI_LINKS}[aria-current="true"]`)).toHaveAttribute("href", "#flashcards", { timeout: T });
    },
  },
  "wiki/search-filtered": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      await page.getByRole("searchbox", { name: "Search the wiki" }).fill("mastery");
      await expect.poll(() => page.locator(WIKI_LINKS).count(), { timeout: T }).toBeLessThan(18);
      await expect(page.locator(WIKI_LINKS).first()).toBeVisible();
    },
  },
  "wiki/search-no-match": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      await page.getByRole("searchbox", { name: "Search the wiki" }).fill("zzqxv");
      await expect(page.locator('nav[aria-label="Contents"]')).toContainText(/Nothing matches/, { timeout: T });
      await expect(page.locator(WIKI_LINKS)).toHaveCount(0);
    },
  },
  "wiki/search-cleared": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      const box = page.getByRole("searchbox", { name: "Search the wiki" });
      await box.fill("mastery");
      await expect.poll(() => page.locator(WIKI_LINKS).count(), { timeout: T }).toBeLessThan(18);
      await box.fill("");
      await expect(box).toHaveValue("");
      await expect(page.locator(WIKI_LINKS)).toHaveCount(18, { timeout: T });
    },
  },
  "wiki/shot-lightbox": {
    persona: "public",
    run: async (page) => {
      await openWiki(page);
      await page.locator('button[aria-label^="Expand "]').first().click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: T });
      await page.waitForTimeout(700);
      await expect(page.getByRole("dialog").getByRole("button", { name: "Close" })).toBeVisible();
    },
  },

  // ═══ global ═══
  "global/404": page404("/definitely-not-a-page"),
};
