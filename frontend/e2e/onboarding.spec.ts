/**
 * Journey #289 — the first-run onboarding funnel renders, advances, and is
 * enforced.
 *
 * `/onboarding` renders BARE — its route sits outside `(shell)`, so it has no
 * ShellFrame, no nav and no `<main>` padding to inherit — and it is the first
 * thing a newly approved student sees. Since #800 the funnel is the Claude
 * Design flow: an intro, then ten screens over seven chapters.
 *
 * Since the 2026-11-12 onboarding decisions it is also a gate: sign in first
 * (no guest onboarding), and onboarding is enforced. The middleware (and the
 * shell's OnboardingGate behind it) sends an approved student who hasn't
 * finished onboarding from the app to /onboarding, and one who has finished
 * from /onboarding to /dashboard.
 *
 * Each screen's rules (birthday, courses, the legal scroll-to-accept, the
 * save's failures) are unit-tested in Onboarding.test.tsx. What this pins is
 * the part only a real stack can show: the gate in both directions, the screen
 * mounting with a real layout box, the step machine driving the frame, the
 * exits — a Back button and a Sign out that are visible (Back used to be a
 * hidden, tabIndex -1 key hint on phones) — and one whole walk through every
 * screen against the real backend: the term the courses screen names
 * (GET /api/onboarding/term), the save, and what the database keeps (and,
 * for the birthday, does not). Steps are found by test id and checked by the
 * stepper's "Step n of 7" line, not by headings, so copy can change freely.
 *
 * USER_NEW is the seeded approved account with onboarding_completed=False;
 * the default storageState (USER_ACTIVE) has finished onboarding.
 */
import { queryRaw } from "./support/db";
import { decryptTexts } from "./support/decrypt";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { BACKEND_URL, FRONTEND_URL, USER_NEW } from "./support/stack";

/** Rich-seed catalog courses (db/seed_local_rich.py) no other seed shares a
 * code with, so each is the one result for its search. ENG150 already has an
 * offering in Fall 2026; HIST200 gets a sectionless one made at enrolment. */
const COURSE_ENG = "rich-course-eng150";
const COURSE_HIST = "rich-course-hist200";
/** A minor the BU list doesn't have: taken as typed (ProgramSelect's own row). */
const OWN_MINOR = "Underwater Basket Weaving";
const OWN_MINOR_SLUG = "underwater-basket-weaving";

/** The account's courses and the term each is enrolled in, by course id. */
async function enrolledCourses(userId: string) {
  return queryRaw(
    `SELECT o.course_id, t.label AS term
       FROM enrollments e
       JOIN course_offerings o ON o.id = e.offering_id
       JOIN terms t ON t.id = o.term_id
      WHERE e.user_id = $1
      ORDER BY o.course_id`,
    [userId],
  );
}

test("the onboarding funnel renders for an un-onboarded user, with Back and Sign out (#289)", async ({ browser }) => {
  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();

  try {
    await page.goto(`${FRONTEND_URL}/onboarding`);
    await expect(page).toHaveURL(/\/onboarding$/);

    const gate = page.getByTestId("onboarding-gate");
    await expect(gate).toBeVisible();

    // The root must actually occupy the screen: it renders bare (no shell),
    // so a broken layout collapses it, which no unit test would catch.
    const box = await gate.boundingBox();
    expect(box, "the onboarding root should have a layout box").not.toBeNull();
    expect(box!.height, "onboarding must fill the viewport, not collapse").toBeGreaterThan(400);

    // After the intro, the first screen asks for a first and an optional
    // last name, both from the account, and Next is gated on the first. The
    // way out is on screen from the start.
    const name = page.getByTestId("onboarding-name");
    await expect(name).toBeVisible({ timeout: 15_000 });
    await expect(name).toHaveValue("Rich");
    await expect(page.getByTestId("onboarding-last-name")).toHaveValue("New");
    await expect(page.getByTestId("onboarding-sign-out")).toBeVisible();
    const next = page.getByTestId("onboarding-continue");
    // The screens take input only once the intro is over (inert before it),
    // which is when Next comes on for the prefilled name.
    await expect(next).toBeEnabled();
    await name.fill("   ");
    await expect(next).toBeDisabled();
    await name.fill("Rich");
    await expect(next).toBeEnabled();

    // Advancing reaches the birthday screen: the cheapest proof the step
    // machine drives the frame.
    await next.click();
    const birthday = page.getByTestId("onboarding-dob");
    await expect(birthday).toBeVisible();
    await expect(birthday).toHaveText("Select your birthday");

    // A birthday under 13 is asked about before anything is blocked, so a
    // slipped year is put right on the spot.
    // The date is picked in a calendar: the field opens it, the year and the
    // month come from their lists, the day is clicked in the grid.
    const dob = (part: string) => page.getByTestId(`onboarding-dob-${part}`);
    const slipped = new Date().getFullYear() - 10;
    await birthday.click();
    await expect(dob("calendar")).toBeVisible();
    await dob("year").click();
    await dob(`year-${slipped}`).click();
    await dob("month").click();
    await dob("month-1").click();
    await dob("day-1").click();
    await expect(page.getByTestId("onboarding-under13-confirm")).toBeVisible();
    await expect(next).toBeDisabled();
    await page.getByTestId("onboarding-under13-change").click();
    await expect(page.getByTestId("onboarding-under13-confirm")).toHaveCount(0);
    await expect(page.getByTestId("onboarding-blocked")).toHaveCount(0);
    // The field is empty again and has focus; its calendar reopens on the
    // month and year that were picked, with nothing chosen.
    await expect(birthday).toBeFocused();
    await expect(birthday).toHaveText("Select your birthday");
    await expect(next).toBeDisabled();
    await birthday.click();
    await expect(dob("month")).toContainText("January");
    await expect(dob("year")).toContainText(String(slipped));
    await expect(dob("calendar").locator('[aria-selected="true"]')).toHaveCount(0);
    await dob("year").click();
    await dob("year-2000").click();
    await dob("day-1").click();
    await expect(dob("calendar")).toHaveCount(0);
    await expect(birthday).toHaveText("January 1, 2000");
    await expect(next).toBeEnabled();
    // Why the birthday is asked for, with the published Privacy Policy a new tab away.
    await expect(page.getByTestId("onboarding-dob-privacy")).toHaveAttribute("href", "/privacy");
    await expect(page.getByTestId("onboarding-dob-privacy")).toHaveAttribute("target", "_blank");

    // Back is a real, visible button, reachable from the keyboard, and
    // returns to the name screen with the answer kept.
    const back = page.getByTestId("onboarding-back");
    await expect(back).toBeVisible();
    await back.focus();
    await expect(back).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("onboarding-name")).toHaveValue("Rich");
  } finally {
    await context.close();
  }
});

test("Back and Sign out stay visible on a phone-sized screen", async ({ browser }) => {
  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  try {
    await page.goto(`${FRONTEND_URL}/onboarding`);
    const name = page.getByTestId("onboarding-name");
    await expect(name).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("onboarding-sign-out")).toBeVisible();
    await name.fill("Rich");
    await page.getByTestId("onboarding-continue").click();
    await expect(page.getByTestId("onboarding-back")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a new student walks the whole flow and lands in the app, with no birthday kept", async ({ browser }) => {
  // What the courses screen must name: the server's own answer, read once
  // straight from the backend (public, like the course search).
  const termRes = await fetch(`${BACKEND_URL}/api/onboarding/term`, { signal: AbortSignal.timeout(10_000) });
  expect(termRes.ok, "GET /api/onboarding/term should answer 200").toBe(true);
  const { label: termLabel } = (await termRes.json()) as { label: string | null };
  expect(termLabel, "the rich seed has a term to enrol into").toBeTruthy();

  // The account starts with nothing onboarding writes.
  expect(await enrolledCourses(USER_NEW)).toEqual([]);

  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const step = page.getByTestId("onboarding-step");
  const next = page.getByTestId("onboarding-continue");

  try {
    await page.goto(`${FRONTEND_URL}/onboarding`);

    // ── About you: the name, then the birthday through the calendar ─────
    const name = page.getByTestId("onboarding-name");
    await expect(name).toBeVisible({ timeout: 15_000 });
    await expect(step).toHaveText("Step 1 of 7: About you");
    // Prefilled from the account; typed over once the intro has handed the
    // screen over (it is inert until then, and Next is off).
    await expect(name).toHaveValue("Rich");
    await expect(next).toBeEnabled();
    await name.fill("Robin");
    await page.getByTestId("onboarding-last-name").fill("Newman");
    await next.click();

    const birthday = page.getByTestId("onboarding-dob");
    const dob = (part: string) => page.getByTestId(`onboarding-dob-${part}`);
    await birthday.click();
    await dob("year").click();
    await dob("year-2000").click();
    await dob("month").click();
    await dob("month-6").click();
    await dob("day-15").click();
    await expect(dob("calendar")).toHaveCount(0);
    await expect(birthday).toHaveText("June 15, 2000");
    await expect(page.getByTestId("onboarding-minor-note")).toHaveCount(0);
    await next.click();

    // ── Your school ──────────────────────────────────────────────────────
    await expect(step).toHaveText("Step 2 of 7: Your school");
    await expect(next).toBeDisabled();
    await page.getByTestId("onboarding-school-bu").click();
    await next.click();

    // ── Your studies: a year, a listed major, a typed-in minor ───────────
    await expect(step).toHaveText("Step 3 of 7: Your studies");
    await expect(next).toBeDisabled();
    await page.getByTestId("onboarding-year").click();
    await page.getByTestId("onboarding-year-junior").click();
    await expect(page.getByTestId("onboarding-year")).toContainText("Junior");
    await expect(next).toBeEnabled();

    await page.getByTestId("onboarding-major").click();
    await page.getByTestId("onboarding-major-search").fill("computer sci");
    await page.getByTestId("onboarding-major-option-computer-science").click();
    await expect(page.getByTestId("onboarding-major")).toHaveAccessibleName("Major (optional): Computer Science");

    await page.getByTestId("onboarding-minor").click();
    await page.getByTestId("onboarding-minor-search").fill(OWN_MINOR);
    await page.getByTestId(`onboarding-minor-option-${OWN_MINOR_SLUG}`).click();
    await expect(page.getByTestId("onboarding-minor")).toHaveAccessibleName(`Minor (optional): ${OWN_MINOR}`);
    await next.click();

    // ── Your courses: under the server's term; add two, remove one, add it back
    await expect(step).toHaveText("Step 4 of 7: Your courses");
    const label = page.getByTestId("onboarding-courses-label");
    await expect(label).toHaveText(`Your ${termLabel} courses`);
    await expect(next).toBeDisabled();
    const search = page.getByTestId("onboarding-course-search");
    const result = (id: string) => page.getByTestId(`onboarding-course-result-${id}`);
    const picked = page.getByTestId("onboarding-courses-picked");

    // By code, typed loosely; then by a word of the name.
    await search.fill("eng 150");
    await result(COURSE_ENG).click();
    await expect(result(COURSE_ENG)).toHaveAttribute("aria-pressed", "true");
    await search.fill("world history");
    await result(COURSE_HIST).click();
    await expect(picked.getByRole("listitem")).toHaveCount(2);
    await expect(label).toHaveText(`Your ${termLabel} courses · 2`);

    await page.getByTestId(`onboarding-course-remove-${COURSE_HIST}`).click();
    await expect(picked.getByRole("listitem")).toHaveCount(1);
    await expect(picked).toContainText("ENG150");
    await expect(result(COURSE_HIST)).toHaveAttribute("aria-pressed", "false");
    await result(COURSE_HIST).click();
    await expect(picked.getByRole("listitem")).toHaveCount(2);
    await next.click();

    // ── Get to know Sapling: two pages of tour ───────────────────────────
    await expect(step).toHaveText("Step 5 of 7: Get to know Sapling");
    await next.click();
    await expect(next).toHaveText("Read the terms");
    await next.click();

    // ── Terms, then Privacy: read to the end, then agree ─────────────────
    for (const doc of ["Terms", "Privacy"]) {
      await expect(step).toHaveText("Step 6 of 7: Terms");
      const agree = page.getByTestId("onboarding-agree");
      await expect(agree, `${doc}: agreeing waits for the end of the document`).toBeDisabled();
      await expect(next).toBeDisabled();
      await page.getByTestId("onboarding-legal-body").evaluate(el => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event("scroll"));
      });
      await expect(agree).toBeEnabled();
      await agree.click();
      await expect(agree).toHaveAttribute("aria-checked", "true");
      await next.click();
    }

    // ── Connect your accounts: skip, and the profile is saved ────────────
    await expect(step).toHaveText("Step 7 of 7: Connect your accounts");
    const saved = page.waitForRequest(
      req => req.method() === "POST" && new URL(req.url()).pathname === "/api/onboarding/profile",
    );
    await page.getByTestId("onboarding-skip").click();
    const body = (await saved).postDataJSON() as Record<string, unknown>;

    // The save says only whether the student is under 18: no date, no age.
    expect(Object.keys(body).sort()).toEqual([
      "accepted_privacy_version", "accepted_terms_version", "course_ids", "custom_courses", "first_name",
      "last_name", "majors", "minors", "school_name", "under_18", "user_id", "year",
    ]);
    expect(body).toMatchObject({
      user_id: USER_NEW,
      first_name: "Robin",
      last_name: "Newman",
      year: "junior",
      majors: ["Computer Science"],
      minors: [OWN_MINOR],
      course_ids: [COURSE_ENG, COURSE_HIST],
      // A Boston University student who typed no course: the keys are sent all the same.
      custom_courses: [],
      school_name: null,
      under_18: false,
    });
    expect(JSON.stringify(body)).not.toMatch(/2000|June|birth|dob/i);

    // …and the student is in the app.
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(page.getByTestId("app-shell")).toBeVisible();

    // The draft (which held the birthday) is gone from the browser.
    const drafts = await page.evaluate(() =>
      Object.keys(localStorage).filter(k => k.startsWith("sapling_onboarding_draft")),
    );
    expect(drafts).toEqual([]);
  } finally {
    await context.close();
  }

  // ── What the database holds ────────────────────────────────────────────
  const [user] = await queryRaw("SELECT onboarding_completed FROM users WHERE id = $1", [USER_NEW]);
  expect(user.onboarding_completed).toBe(true);

  const [profile] = await queryRaw(
    "SELECT name, first_name, last_name, year, majors, minors FROM user_profiles WHERE user_id = $1",
    [USER_NEW],
  );
  expect(profile.year).toBe("junior");
  expect(profile.majors).toEqual(["Computer Science"]);
  expect(profile.minors).toEqual([OWN_MINOR]);
  // Names are encrypted at rest, and open to what was typed.
  const cells = (["name", "first_name", "last_name"] as const).map(column => ({
    value: String(profile[column]),
    table: "user_profiles",
    column,
    row: USER_NEW,
  }));
  for (const c of cells) expect(c.value).not.toMatch(/Robin|Newman/);
  expect(await decryptTexts(cells)).toEqual(["Robin Newman", "Robin", "Newman"]);

  // Both courses, enrolled in the term the screen named.
  expect(await enrolledCourses(USER_NEW)).toEqual([
    { course_id: COURSE_ENG, term: termLabel },
    { course_id: COURSE_HIST, term: termLabel },
  ]);

  // An adult's save does not apply the under-18 privacy defaults.
  expect(
    await queryRaw(
      "SELECT 1 FROM user_settings WHERE user_id = $1 AND profile_visibility = 'private'",
      [USER_NEW],
    ),
  ).toEqual([]);

  // There is nowhere a birthday or an age could be kept: no such column.
  const columns = await queryRaw(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (column_name ~* '(birth|dob|^age$|_age$)')`,
  );
  expect(columns).toEqual([]);
});

test("a confirmed birthday under 13 blocks the account and keeps nothing", async ({ browser }) => {
  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const saves: string[] = [];
  page.on("request", req => {
    if (new URL(req.url()).pathname.startsWith("/api/onboarding/profile")) saves.push(req.method());
  });

  try {
    await page.goto(`${FRONTEND_URL}/onboarding`);
    await expect(page.getByTestId("onboarding-name")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("onboarding-continue").click();

    const dob = (part: string) => page.getByTestId(`onboarding-dob-${part}`);
    await page.getByTestId("onboarding-dob").click();
    await dob("year").click();
    await dob(`year-${new Date().getFullYear() - 10}`).click();
    await dob("day-1").click();
    await page.getByTestId("onboarding-under13-yes").click();

    const blocked = page.getByTestId("onboarding-blocked");
    await expect(blocked).toBeVisible();
    await expect(page.getByTestId("onboarding-blocked-title")).toBeFocused();
    await expect(page.getByTestId("onboarding-dob")).toHaveCount(0);
    await expect(page.getByTestId("onboarding-continue")).toBeDisabled();
    await expect(page.getByTestId("onboarding-blocked-sign-out")).toBeVisible();

    // Still blocked after a reload: the answer is remembered for the account.
    await page.reload();
    await expect(blocked).toBeVisible({ timeout: 15_000 });
    // Nothing from the flow was kept in the browser's draft, the birthday included.
    const draft = await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith("sapling_onboarding_draft"))?.[1] ?? "",
    );
    expect(draft).not.toMatch(/dobY":"\d/);
  } finally {
    await context.close();
  }

  expect(saves, "a blocked account never saves a profile").toEqual([]);
  const [user] = await queryRaw("SELECT onboarding_completed FROM users WHERE id = $1", [USER_NEW]);
  expect(user.onboarding_completed).toBe(false);
});

test("an un-onboarded student opening the app is sent to /onboarding", async ({ browser }) => {
  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();

  try {
    await page.goto(`${FRONTEND_URL}/dashboard`);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId("onboarding-gate")).toBeVisible();
    await expect(page.getByTestId("app-shell")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("an onboarded student opening /onboarding is sent to the dashboard", async ({ page }) => {
  // The default storageState is USER_ACTIVE, who has finished onboarding.
  await page.goto(`${FRONTEND_URL}/onboarding`);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("app-shell")).toBeVisible();
  await expect(page.getByTestId("onboarding-gate")).toHaveCount(0);
});
