/**
 * The guided tours (flag `guided_onboarding`; components/tour/): each page's
 * tour walked step by step against the real pages, as a Getting started step
 * queues it. The welcome tour on the dashboard is walked in
 * onboarding-guided.spec.ts, straight after onboarding.
 *
 * Every step is checked the same way: the spotlight frames the step's target,
 * the card is fully on screen and doesn't cover the target, and a step to act
 * on carries the focal point. The tours run for real students' pages, so the
 * variant a page shows is the seed's: USER_ACTIVE has a quiz picked and
 * deadlines, USER_SECOND has neither.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import { setUserFlag } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_ACTIVE, USER_SECOND } from "./support/stack";

const FIXTURE_PDF = path.join(__dirname, "fixtures", "upload-journey.pdf");
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Every element scrolled sideways: none should be, on any step. */
const slidSideways = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("*")].filter(el => el.scrollLeft > 0).map(el => el.tagName));

async function open(browser: Browser, userId: string, options: Parameters<Browser["newContext"]>[0] = {}) {
  await setUserFlag("guided_onboarding", userId, "on");
  const storageState = await mintStorageState(userId, "Tour Student");
  const context = await browser.newContext({ storageState, ...options });
  // The tutor's one-time notice is walked in onboarding-guided.spec.ts.
  await context.addInitScript(() => window.localStorage.setItem("sapling_disclaimer_ack", "true"));
  return context;
}

/** Queue a tour as the Getting started card does, then open its page. */
async function startTour(page: Page, userId: string, tour: string, pagePath: string) {
  await page.goto(`${FRONTEND_URL}/settings`);
  await page.evaluate(
    ([key, id]) => window.localStorage.setItem(key, JSON.stringify({ welcomeSeen: true, pending: { id, at: Date.now() } })),
    [`sapling.tour.v1:${userId}`, tour] as const,
  );
  await page.goto(`${FRONTEND_URL}${pagePath}`);
}

type Box = { x: number; y: number; width: number; height: number };
const contains = (outer: Box, inner: Box) =>
  outer.x <= inner.x + 1 && outer.y <= inner.y + 1
  && outer.x + outer.width >= inner.x + inner.width - 1 && outer.y + outer.height >= inner.y + inner.height - 1;
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

/** The step on screen is `title`, framed on `target`, and its card is clear of it and on screen. */
async function expectStep(page: Page, target: Locator, title: string, kind: "act" | "explain") {
  const tour = page.getByTestId("tour");
  await expect(page.getByTestId("tour-card").getByRole("heading")).toHaveText(title, { timeout: 30_000 });
  await expect(tour).toHaveAttribute("data-phase", "shown");
  const viewport = page.viewportSize()!;
  // The spotlight and the card glide between steps: wait for them to land.
  await expect.poll(async () => {
    const [spot, aim, card] = await Promise.all([
      page.getByTestId("tour-spotlight").boundingBox(),
      target.boundingBox(),
      page.getByTestId("tour-card").boundingBox(),
    ]);
    if (!spot || !aim || !card) return "not drawn";
    if (!contains(spot, aim)) return "spotlight misses the target";
    if (overlaps(card, aim)) return "card covers the target";
    if (!contains({ x: 0, y: 0, width: viewport.width, height: viewport.height }, card)) return "card off screen";
    return "framed";
  }, { timeout: 10_000 }).toBe("framed");
  if (kind === "act") {
    await expect(page.getByTestId("tour-beacon")).toBeVisible();
    await expect(page.getByTestId("tour-next")).toHaveCount(0);
  } else {
    await expect(page.getByTestId("tour-beacon")).toHaveCount(0);
    // The card takes the keyboard (Enter moves on), so no ring shows on a button nobody reached.
    await expect(page.getByTestId("tour-card")).toBeFocused();
  }
}

async function expectNoTour(page: Page) {
  await expect(page.getByTestId("tour")).toHaveCount(0, { timeout: 10_000 });
}

test("the Library tour walks a first upload: Upload, the file, its course, then add it", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "file", "/library");
    const upload = page.getByTestId("library-upload");
    await expectStep(page, upload, "Add your first file", "act");
    await expect(upload).toBeFocused();
    await expect(page.getByTestId("tour-card")).toContainText("Skip tour");

    // The dim holds the page: a click on it doesn't reach what's under it.
    const search = page.getByTestId("library-search");
    const box = (await search.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(search).not.toBeFocused();
    await expect(page.getByTestId("tour")).toHaveAttribute("data-tour-step", "upload");

    // Pressing the control does its job and moves the tour on.
    await upload.click();
    const documents = page.getByTestId("library-upload-documents");
    await expectStep(page, documents, "Choose a file", "act");

    const chooser = page.waitForEvent("filechooser");
    await documents.click();
    await (await chooser).setFiles(FIXTURE_PDF);

    // Nothing in "upload-journey" names a course: the student picks one.
    const where = page.getByTestId("library-upload-where");
    const courses = where.getByRole("radiogroup");
    await expectStep(page, courses, "Pick its course", "act");
    await expect(page.getByTestId("tour-card")).toContainText("Choose the course it's for");
    await expect(page.getByTestId("library-upload-confirm")).toBeDisabled();
    await courses.getByRole("radio").first().click();

    const confirm = page.getByTestId("library-upload-confirm");
    await expectStep(page, confirm, "Upload it", "act");
    await expect(page.getByTestId("tour-card")).toContainText(`Press “${(await confirm.innerText()).trim()}”`);
    await expect(confirm).toBeFocused();

    // Skip ends it; the dialog is the student's to finish or cancel, and
    // keeps the keyboard (Escape closes it).
    await page.getByTestId("tour-skip").click();
    await expectNoTour(page);
    await expect(where).toBeVisible();
    await expect.poll(() => where.evaluate(el => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(where).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("the whole upload dialog stays usable during the tour: its Cancel takes the tour back to Upload", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, { viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "file", "/library");
    const upload = page.getByTestId("library-upload");
    await expectStep(page, upload, "Add your first file", "act");
    await upload.click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("library-upload-documents").click();
    await (await chooser).setFiles(FIXTURE_PDF);
    const where = page.getByTestId("library-upload-where");
    await expectStep(page, where.getByRole("radiogroup"), "Pick its course", "act");
    // A real mouse click on the dialog's Cancel, outside the spotlight.
    await where.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(where).toHaveCount(0);
    await expectStep(page, upload, "Add your first file", "act");
  } finally {
    await context.close();
  }
});

test("the Library tour passes over the course Sapling already picked", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "file", "/library");
    // Pressed before the tour has shown: it meets the student at the menu.
    await page.getByTestId("library-upload").click();
    await expectStep(page, page.getByTestId("library-upload-documents"), "Choose a file", "act");
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("library-upload-documents").click();
    // A file named after one of the student's courses: the dialog picks it.
    await (await chooser).setFiles({ name: "history-week-1.pdf", mimeType: "application/pdf", buffer: readFileSync(FIXTURE_PDF) });

    const courses = page.getByTestId("library-upload-where").getByRole("radiogroup");
    const picked = courses.getByRole("radio", { checked: true });
    await expect(picked).toHaveCount(1, { timeout: 30_000 });
    // Nothing to do there: straight on to adding it, which names the course.
    await expectStep(page, page.getByTestId("library-upload-confirm"), "Upload it", "act");
    const code = (await picked.innerText()).split("\n")[0].trim();
    await expect(page.getByTestId("tour-card")).toContainText(`It goes in ${code}. Press`);
    await page.keyboard.press("Escape");
  } finally {
    await context.close();
  }
});

test("the tutor tour points at the course, then waits for a question", async ({ browser }) => {
  const context = await open(browser, USER_ACTIVE, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_ACTIVE, "tutor", "/learn");
    const course = page.locator('button[data-testid="chat-home-box-course"]');
    await expectStep(page, course, "Pick a course", "explain");

    // The menu it points at opens over the tour: the tour steps aside, and
    // comes back on the same step once the menu closes.
    await course.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByTestId("tour")).toHaveAttribute("data-paused", "");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByTestId("tour")).not.toHaveAttribute("data-paused", "");
    await expect(page.getByTestId("tour")).toHaveAttribute("data-tour-step", "course");
    await page.getByTestId("tour-next").click();

    const box = page.getByTestId("chat-home-box");
    await expectStep(page, box, "Ask about any concept", "act");
    const input = page.getByTestId("chat-home-box-input");
    await expect(input).toBeFocused();
    // Typing is using it: the last step done, the tour ends and the words stay.
    await page.keyboard.type("What is a derivative?");
    await expectNoTour(page);
    await expect(input).toHaveValue("What is a derivative?");
    await expect(input).toBeFocused();
  } finally {
    await context.close();
  }
});

test("the quiz tour shows a student the quiz picked for them, then Start", async ({ browser }) => {
  const context = await open(browser, USER_ACTIVE, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_ACTIVE, "quiz", "/quiz");
    await expectStep(page, page.getByTestId("quiz-proposal"), "A quiz picked for you", "explain");
    await page.getByTestId("tour-next").click();
    const start = page.getByTestId("quiz-start");
    await expectStep(page, start, "Start when you're ready", "act");
    await expect(start).toBeFocused();
    // Escape ends it, and the page is the student's again.
    await page.keyboard.press("Escape");
    await expectNoTour(page);
    await expect(start).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("the quiz tour tells a student with no map yet where quizzes come from", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "quiz", "/quiz");
    await expectStep(page, page.getByTestId("quiz-empty-state"), "Quizzes come from your map", "explain");
    // One step that explains: one way out.
    await expect(page.getByTestId("tour-progress")).toHaveCount(0);
    await expect(page.getByTestId("tour-skip")).toHaveCount(0);
    await expect(page.getByTestId("tour-next")).toHaveText("Got it");
    await page.getByTestId("tour-next").click();
    await expectNoTour(page);
  } finally {
    await context.close();
  }
});

test("the deadlines tour points at importing a syllabus, on an empty calendar and a full one", async ({ browser }) => {
  // An empty calendar frames its whole empty state (the card stays below it,
  // off the page's own steps) and waits for its import button.
  for (const [userId, frame, press] of [
    [USER_SECOND, "calendar-empty", "calendar-empty-import"],
    [USER_ACTIVE, "calendar-import-syllabus", "calendar-import-syllabus"],
  ] as const) {
    const context = await open(browser, userId, { viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    try {
      await startTour(page, userId, "deadlines", "/calendar");
      await expectStep(page, page.getByTestId(frame), "Import your syllabus", "act");
      await expect(page.getByTestId("tour-skip")).toHaveText("Not now");
      const target = page.getByTestId(press);
      await expect(target).toBeFocused();
      await target.click();
      await expectNoTour(page);
    } finally {
      await context.close();
    }
  }
});

test("a tour ends when the student leaves its page, and doesn't come back", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "file", "/library");
    await expectStep(page, page.getByTestId("library-upload"), "Add your first file", "act");
    await page.goto(`${FRONTEND_URL}/dashboard`);
    await expectNoTour(page);
    await page.goto(`${FRONTEND_URL}/library`);
    await expect(page.getByTestId("library-upload")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1_500);
    await expectNoTour(page);
  } finally {
    await context.close();
  }
});

test("on a phone, every Library and deadlines step is framed and its card fits", async ({ browser }) => {
  const context = await open(browser, USER_SECOND, PHONE);
  const page = await context.newPage();
  try {
    await startTour(page, USER_SECOND, "file", "/library");
    const upload = page.getByTestId("library-upload");
    await expectStep(page, upload, "Add your first file", "act");
    // Reaching Upload didn't slide the page sideways.
    expect(await slidSideways(page)).toEqual([]);
    await upload.click();
    const documents = page.getByTestId("library-upload-documents");
    await expectStep(page, documents, "Choose a file", "act");
    const chooser = page.waitForEvent("filechooser");
    await documents.click();
    await (await chooser).setFiles(FIXTURE_PDF);
    const courses = page.getByTestId("library-upload-where").getByRole("radiogroup");
    await expectStep(page, courses, "Pick its course", "act");
    expect(await slidSideways(page)).toEqual([]);
    await courses.getByRole("radio").first().click();
    await expectStep(page, page.getByTestId("library-upload-confirm"), "Upload it", "act");
    await page.getByTestId("tour-skip").click();
    await expectNoTour(page);

    await startTour(page, USER_SECOND, "deadlines", "/calendar");
    await expectStep(page, page.getByTestId("calendar-empty-import"), "Import your syllabus", "act");
    expect(await slidSideways(page)).toEqual([]);
  } finally {
    await context.close();
  }
});
