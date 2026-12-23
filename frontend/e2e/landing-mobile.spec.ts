/**
 * The landing page on a phone, a phone held sideways and a short window.
 *
 * A phone (under 640px) has its own landing: nothing is drawn over the hero,
 * a bar with the wordmark and Sign In comes back on the way up the page
 * (PhoneNavBar), and the steps are a swipe deck. From 640px the page keeps
 * the wide window's Sign In and Get Started, held in the top right corner.
 *
 * Each case here is a real regression, measured on the page because the
 * unit lane (jsdom) lays nothing out:
 *   - at 390px the page ran off the right edge;
 *   - in a short window the wordmark ran under Sign In (700 by 480, a phone
 *     667px long held sideways);
 *   - the squirrel on the recording's frame rose into the sentence above it
 *     (a 320px phone) and stood against its last word (844 by 390);
 *   - "Common questions" was shrunk to make room for its squirrel;
 *   - the footer's rows were 12px apart, so a tap under a link opened the
 *     link below it;
 *   - "Start growing" ran off the right edge of a phone under 320px;
 *   - the recording left the greeting while it was still typing itself;
 *   - the recording's picture took in the app shell's green as a line along
 *     the frame's own edge, cut the graph's key in half under the concept's
 *     card, and ran its foot through today's cards (a mastery bar along the
 *     frame's foot); a phone held sideways cut the streak's card instead;
 *   - back on the dashboard, the tutor's buttons stood over the greeting
 *     for a quarter of a second.
 *
 * Public surface: no auth, no DB. `test` comes from @playwright/test rather
 * than support/fixtures because there is no row to reset, and the injected
 * storageState is dropped so this is what a signed-out visitor sees.
 */
import { expect, test, type Page } from "@playwright/test";

type Size = { width: number; height: number };

/** iPhone 14/15 CSS viewport, with the browser's toolbars showing. */
const PHONE: Size = { width: 390, height: 664 };
/** The narrowest phone still sold (iPhone SE, first generation). */
const SMALL: Size = { width: 320, height: 568 };

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: PHONE,
  hasTouch: true,
  isMobile: true,
});

/** Settle the landing: intro overlay, hero cascade, first engine measure. */
async function openLanding(page: Page, size: Size = PHONE): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2_500);
}

/** Scrolls a section's top to the window's top and lets it draw. */
async function goTo(page: Page, id: string): Promise<void> {
  await page.evaluate((section) => {
    const top = document.getElementById(section)!.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top);
  }, id);
  await page.waitForTimeout(900);
}

type Box = { left: number; top: number; right: number; bottom: number };

/** Where an element's own words are drawn (not its box, which runs the
 *  column's width), and where another element is. */
async function wordsAndBox(page: Page, words: string, other: string): Promise<{ words: Box; other: Box; size: number }> {
  return page.evaluate(
    ([w, o]) => {
      const flat = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      const el = document.querySelector(w)!;
      const range = document.createRange();
      range.selectNodeContents(el);
      return {
        words: flat(range.getBoundingClientRect()),
        other: flat(document.querySelector(o)!.getBoundingClientRect()),
        size: parseFloat(getComputedStyle(el).fontSize),
      };
    },
    [words, other],
  );
}

const overlap = (a: Box, b: Box) => a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top;

test("a phone: nothing stands over the hero, and nothing runs off the side", async ({ page }) => {
  await openLanding(page);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  // No Sign In or Get Started over the hero: the phone's bar is off screen.
  await expect(page.locator(".ld-nav-cta")).toHaveCount(0);
  await expect(page.getByTestId("landing-phone-nav")).not.toBeInViewport();
  await expect(page.getByRole("button", { name: "Join the beta" }).first()).toBeInViewport();
});

test("a phone: the bar comes back on the way up, with full-size targets", async ({ page }) => {
  await openLanding(page);
  await goTo(page, "features");
  await expect(page.getByTestId("landing-phone-nav")).not.toBeInViewport();

  await page.mouse.wheel(0, -160);
  const bar = page.getByTestId("landing-phone-nav");
  await expect(bar).toBeInViewport();
  for (const target of [bar.getByTestId("landing-nav-logo"), bar.getByTestId("signin-trigger")]) {
    const box = await target.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE.width);
  }
});

/** The phone's sections below the hero, in order. The journal comes and
 *  goes with its posts, so it is not required. */
const SECTIONS = ["steps", "dashboard", "features", "answers", "cta"];

for (const size of [PHONE, SMALL]) {
  test(`${size.width}px: the page runs its sections in order, never wider than the phone`, async ({ page }) => {
    await openLanding(page, size);
    expect(await page.evaluate(() => [...document.querySelectorAll("section[id]")].map((s) => s.id))).toEqual(
      expect.arrayContaining(SECTIONS),
    );
    const order = await page.evaluate(
      (ids) => ids.map((id) => document.getElementById(id)!.getBoundingClientRect().top + window.scrollY),
      SECTIONS,
    );
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Down the whole page, a screen at a time: nothing sticks out sideways.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < height; y += size.height) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    }
  });
}

/** Short windows from 640px, where Sign In and Get Started share the top
 *  row with the wordmark: phones held sideways and a small browser window. */
const SHORT: Size[] = [
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 700, height: 480 },
  { width: 844, height: 390 },
];

for (const size of SHORT) {
  test(`${size.width} by ${size.height}: the wordmark stops short of Sign In`, async ({ page }) => {
    await openLanding(page, size);
    const mark = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
    const signIn = (await page.getByTestId("signin-trigger").boundingBox())!;
    const sameRow = mark.y < signIn.y + signIn.height && signIn.y < mark.y + mark.height;
    if (sameRow) expect(mark.x + mark.width).toBeLessThanOrEqual(signIn.x - 16);
    // And the hero still shows its button and the top of the tree's room.
    await expect(page.getByRole("button", { name: "Join the beta" }).first()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
}

for (const size of [SMALL, PHONE, { width: 568, height: 320 }, ...SHORT]) {
  test(`${size.width} by ${size.height}: the squirrel on the recording stands clear of the sentence`, async ({ page }) => {
    await openLanding(page, size);
    await goTo(page, "dashboard");
    const at = await wordsAndBox(page, "#dashboard h2 + p", '[data-testid="squirrel-dashboard"]');
    expect(overlap(at.words, at.other)).toBe(false);
    // Under its words, the squirrel starts below them.
    const under = at.other.left < at.words.right && at.words.left < at.other.right;
    if (under) expect(at.other.top - at.words.bottom).toBeGreaterThanOrEqual(8);
  });
}

for (const size of [SMALL, PHONE]) {
  test(`${size.width}px: "Common questions" keeps its size, clear of its squirrel`, async ({ page }) => {
    await openLanding(page, size);
    await goTo(page, "answers");
    const at = await wordsAndBox(page, "#answers h2", '[data-testid="squirrel-answers"]');
    expect(at.size).toBeGreaterThanOrEqual(31.5);
    expect(at.words.right).toBeLessThanOrEqual(size.width);
    expect(overlap(at.words, at.other)).toBe(false);
  });
}

/** A phone at its narrowest: 280px is a folded Galaxy Fold, and what a
 *  320px phone lays out once its reader zooms the page a step. */
const NARROW: Size = { width: 280, height: 653 };

for (const size of [NARROW, SMALL, PHONE]) {
  test(`${size.width}px: "Start growing" fits the phone, its button under its middle`, async ({ page }) => {
    await openLanding(page, size);
    await goTo(page, "cta");
    const at = await wordsAndBox(page, "#cta h2", '[data-testid="final-cta"]');
    // The heading was as wide as its words at their least size (277px):
    // on a narrower phone it ran off the right edge and took the button
    // off centre with it.
    expect(at.words.left).toBeGreaterThanOrEqual(0);
    expect(at.words.right).toBeLessThanOrEqual(size.width);
    expect(Math.abs((at.other.left + at.other.right) / 2 - size.width / 2)).toBeLessThanOrEqual(1);
    expect(at.other.left).toBeGreaterThanOrEqual(0);
    expect(at.other.right).toBeLessThanOrEqual(size.width);
  });
}

test("the footer's links each keep their own tap, row to row", async ({ page }) => {
  await openLanding(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(600);

  const result = await page.evaluate(() => {
    const links = [...document.querySelectorAll<HTMLElement>(".ld-footer-links a")];
    const rows = new Map<number, HTMLElement[]>();
    for (const a of links) {
      const top = Math.round(a.getBoundingClientRect().top);
      rows.set(top, [...(rows.get(top) ?? []), a]);
    }
    const tops = [...rows.keys()].sort((a, b) => a - b);
    const wrong: string[] = [];
    let least = Infinity;
    for (let i = 0; i + 1 < tops.length; i++) {
      const upper = rows.get(tops[i])![0];
      const lower = rows.get(tops[i + 1])![0];
      const u = upper.getBoundingClientRect();
      const l = lower.getBoundingClientRect();
      least = Math.min(least, l.top - u.bottom);
      const x = Math.max(u.left, l.left) + 6;
      // Just under the upper link is still the upper link; just over the
      // lower one, the lower.
      for (const [y, want] of [[u.bottom + 5, upper], [l.top - 5, lower]] as const) {
        const hit = document.elementFromPoint(x, y)?.closest("a");
        if (hit !== want) wrong.push(`${want.textContent} at +${Math.round(y - u.bottom)}px: ${hit?.textContent ?? "nothing"}`);
      }
    }
    return { coarse: matchMedia("(pointer: coarse)").matches, rows: tops.length, least, wrong };
  });

  expect(result.coarse).toBe(true);
  expect(result.rows).toBeGreaterThan(1);
  expect(result.least).toBeGreaterThanOrEqual(24);
  expect(result.wrong).toEqual([]);
});

test("the recording shows the greeting whole before it leaves it", async ({ page }) => {
  await openLanding(page);
  await goTo(page, "dashboard");

  // Watches the camera frame by frame: the greeting as it stood when the
  // picture first left home.
  const left = await page.evaluate(
    () =>
      new Promise<{ moved: boolean; greeting: string; follows: boolean }>((resolve) => {
        const started = performance.now();
        let home: string | null = null;
        const x = (shift: string) => parseFloat(shift) || 0;
        const tick = () => {
          const win = document.querySelector<HTMLElement>("[data-reel-window]");
          const greeting = document.querySelector("[data-reel-head] h1")?.textContent ?? "";
          const shift = win?.style.translate ?? "";
          if (win && shift && home === null) home = shift;
          const follows = !!win && win.className.includes("will-change");
          if (home !== null && Math.abs(x(shift) - x(home)) > 4) return resolve({ moved: true, greeting, follows });
          if (performance.now() - started > 12_000) return resolve({ moved: false, greeting, follows });
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );

  expect(left.follows).toBe(true);
  expect(left.moved).toBe(true);
  expect(left.greeting).toContain("Welcome back, Maya");
});

/** What one pass of the recording showed, watched frame by frame. Margins
 *  are px inside the picture's edge: negative is cut, or out of it. */
type Watched = {
  follows: boolean;
  /** The most of the app shell's green the picture took in, above the page's
   *  panel, right of it or under it. */
  shell: number;
  /** Frames in which a control of the screen not on show could be seen. */
  lingering: number;
  key: string;
  /** With the pointer at rest on the homework's row. */
  plan: null | { column: [top: number, foot: number]; card: [top: number, foot: number]; streakFoot: number };
};

/** Brings the recording's frame up the window and watches it until the
 *  pointer has rested on today's homework (about 16 s in). */
async function watchRecording(page: Page): Promise<Watched> {
  await goTo(page, "dashboard");
  await page.waitForSelector("[data-reel-window]", { state: "attached", timeout: 15_000 });
  await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>("[data-reel-window]")!.parentElement!;
    window.scrollTo(0, frame.getBoundingClientRect().top + window.scrollY - 8);
  });
  return page.evaluate(
    () =>
      new Promise<Watched>((resolve) => {
        const win = document.querySelector<HTMLElement>("[data-reel-window]")!;
        const frame = win.parentElement!;
        const find = (selector: string) => win.querySelector<HTMLElement>(selector);
        const seen: Watched = { follows: win.className.includes("will-change"), shell: 0, lingering: 0, key: "", plan: null };
        const started = performance.now();
        // The picture's place when it last moved, and the frames since. The
        // camera eases onto its framing on a spring (./camera), which closes
        // the last hundredths of a pixel for the whole of the pointer's hold:
        // still means it has moved less than a quarter of a pixel since.
        let anchor: [number, number] | null = null;
        let still = 0;
        const tick = () => {
          const f = frame.getBoundingClientRect();
          const panel = find("[data-reel-panel]")!.getBoundingClientRect();
          seen.shell = Math.max(seen.shell, panel.top - f.top, f.bottom - panel.bottom, f.right - panel.right);
          for (const screen of win.querySelectorAll<HTMLElement>("[data-reel-screen].invisible")) {
            if (getComputedStyle(screen).opacity === "0") continue;
            if ([...screen.querySelectorAll("button, a")].some((el) => getComputedStyle(el).visibility === "visible")) seen.lingering += 1;
          }
          if (!seen.key) seen.key = getComputedStyle(find('[data-testid="dashboard-stage-key"]')!).visibility;

          const [x, y] = (win.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
          if (anchor && Math.abs(x - anchor[0]) < 0.25 && Math.abs(y - anchor[1]) < 0.25) still += 1;
          else [anchor, still] = [[x, y], 0];
          const row = find('[data-testid="dashboard-plan-due-demo-homework-6"]')?.getBoundingClientRect();
          const shown = !find('[data-reel-screen="dashboard"]')!.className.includes("invisible");
          if (row && shown && still >= 20 && row.left >= f.left && row.right <= f.right && row.top >= f.top && row.bottom <= f.bottom) {
            const inside = (selector: string): [number, number] => {
              const r = find(selector)!.getBoundingClientRect();
              return [r.top - f.top, f.bottom - r.bottom];
            };
            seen.plan = {
              column: inside('[data-testid="dashboard-stage-panels"]'),
              card: inside('[data-testid="dashboard-plan"]'),
              streakFoot: find('[data-testid="dashboard-streak"]')!.getBoundingClientRect().bottom - f.top,
            };
            return resolve(seen);
          }
          if (performance.now() - started > 32_000) return resolve(seen);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

test("the recording's picture keeps off the app's shell, shows today's cards whole and nothing of the screen it left", async ({ page }) => {
  await openLanding(page);
  const seen = await watchRecording(page);

  expect(seen.follows).toBe(true);
  // The shell's green drew a line along the frame's top over the greeting.
  expect(seen.shell).toBeLessThanOrEqual(0.5);
  // The tutor's New plan and New chat stood over the dashboard's greeting.
  expect(seen.lingering).toBe(0);
  // The graph's key was cut in half under the concept's card.
  expect(seen.key).toBe("hidden");
  // The streak, the plan and the courses, each whole: the picture's foot ran
  // through the mastery bar.
  expect(seen.plan).not.toBeNull();
  expect(seen.plan!.column[0]).toBeGreaterThanOrEqual(1);
  expect(seen.plan!.column[1]).toBeGreaterThanOrEqual(1);
});

test("a phone held sideways: the recording shows the plan's card whole, under the card it leaves out", async ({ page }) => {
  await openLanding(page, { width: 568, height: 320 });
  const seen = await watchRecording(page);

  expect(seen.follows).toBe(true);
  expect(seen.shell).toBeLessThanOrEqual(0.5);
  expect(seen.plan).not.toBeNull();
  // The picture is too short for the three cards: it starts in the gap
  // above the plan's, where it ran through the streak's weekdays.
  expect(seen.plan!.card[0]).toBeGreaterThanOrEqual(1);
  expect(seen.plan!.card[1]).toBeGreaterThanOrEqual(1);
  expect(seen.plan!.streakFoot).toBeLessThanOrEqual(0);
});

test("the beta dialog fits the phone and leads with the form", async ({ page }) => {
  await openLanding(page);
  await page.getByRole("button", { name: "Join the beta" }).first().click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(PHONE.width);
  expect(box!.height).toBeLessThanOrEqual(PHONE.height);
  await expect(dialog.getByLabel("Email address")).toBeInViewport();
  // the drawing-and-perks panel is tablet-and-up; on a phone the drawing
  // sits small above the form, which is the action
  await expect(page.locator(".ld-beta-left")).toBeHidden();
  await expect(page.locator(".ld-beta-right").getByTestId("waitlist-art")).toBeVisible();
  // and it all fits: the card does not scroll inside itself
  expect(
    await page.locator(".ld-betacard").evaluate((el) => el.scrollHeight > el.clientHeight + 1),
  ).toBe(false);
});
