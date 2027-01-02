/**
 * The accessibility lane (learning-loop spec §13 A135): axe-core's WCAG 2.0 /
 * 2.1 level A and AA rules (support/a11y.ts) run against every student surface
 * in its key states, plus one admin page. Any violation fails the test; each
 * test scans all of its states before it fails (soft assertions), so one run
 * reports everything.
 *
 * Surfaces and states:
 *  - the shell on a phone (the PhoneNav bar), with its menu open;
 *  - dashboard (and its courses key open), library (documents, a document's
 *    details dialog, the upload menu), study (the Study hub with its
 *    tools and a Flashcards card with reviews due, its course picker open, the deadlines pop-up, the dates
 *    editor, a concept's actions menu, the daily goal editor; the Study Guides
 *    home, the New study guide dialog with its class list open and with a
 *    class chosen, a guide open; flashcards), notes, settings (every tab),
 *    another student's profile, quiz (the Builder empty and
 *    with a selection, Setup, the 26-type picker, generating, a question,
 *    its three panels, a refused control and the leave dialog —
 *    docs/design/quiz-v2.md §10.3),
 *    the admin check-item queue and key audit;
 *  - connecting Claude (Trov #168, #169; its API fulfilled in the browser,
 *    support/mcp.ts): Settings > Connected accounts not connected (open, its
 *    steps shown, collapsed) and connected (the banner, the course picker,
 *    the Disconnect confirm, collapsed), the consent page (ready, expired,
 *    signed out) and the notes Claude saved (the banner, the chip and the
 *    review bar, the From Claude filter, a kept note);
 *  - the learning loop (on for every student): the Tutor home (ChatHome),
 *    New plan's concept grid, a plan session (its plan sidebar), the goal
 *    editor searching its concepts, the
 *    check-in question, an answered one kept in the conversation, the plan, a
 *    teaching turn with the session's artifacts pane, a check card with its
 *    hint ladder (its worked steps), the verdict, a multiple-choice check card,
 *    the wrap-up and the course page; an exam (New session's Prepare, the
 *    course page's Plan); a chat and its quick check; the budget pause with the degraded-mode
 *    notes; the review queue in its Study modal (a flashcard, its answer, the
 *    rated result, a multiple-choice check) and the retention check in its
 *    modal (its entry, opened with nothing eligible); a segment's ungraded
 *    guess (multiple choice, after the check-in) and the worked example's
 *    "why" prompt (spec §13 A138, A139); the calendar;
 *  - a school and courses of the student's own: onboarding's school screen
 *    with "My school isn't listed" and its name field, the courses screen for
 *    another school (a typed course added) and for Boston University ("Add a
 *    course that isn't listed" open); the Courses & Semesters hub's "Add your
 *    own course", beside the catalog and alone (a typed school, routed); the
 *    upload dialog's "Add "<text>" as your own course";
 *  - the upload rights notice (#1087) asking for
 *    its confirmation, in the Library's upload dialog and the upload modal.
 *
 * Determinism: function mode (agents/function_handlers_e2e.py) supplies every
 * model's text; scans run with reduced motion and wait for animations to end.
 * The seeded loop items are free-text only (db/seed_local_rich.py
 * SEED_LOOP_FORMATS), so the two multiple-choice cards are rendered from a
 * routed `/check/next` and `/review/next` answer carrying an `mc_reason` pose,
 * fulfilled in the browser (the server poses nothing): the scan checks their
 * markup, and nothing is submitted from them. The preparing note comes from a
 * routed `/probe/next` saying questions are being prepared (function mode never
 * drafts on a schedule).
 */
import path from "node:path";

import type { Browser, Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { queryRaw, seedTeachPromptItems } from "./support/db";
import { expect, test } from "./support/fixtures";
import { learningParams } from "./support/params";
import { showsAnotherItem } from "./support/probe";
import { holdBuilding } from "./support/quizV2";
import { markNotesFromClaude, mockMcp } from "./support/mcp";
import { mintStorageState } from "./support/session";
import { USER_ACTIVE, USER_CAPPED, USER_LOOP, USER_NEW } from "./support/stack";
import { liveCheck, liveCheckCard, liveProbe, passQuickGuess, sendInComposer, startTopicSession, startTyped } from "./support/tutor";
import { forgetUploadRights } from "./support/uploadRights";

const USER_ADMIN = "rich-user-admin"; // seeded with the admin role
const USER_SECOND = "rich-user-second";
/** The seeded struggling concept (db/seed_local_rich.py), as the quiz journeys use it. */
const QUIZ_NODE = "rich-node-cs-recursion";
/** The course the rich seed hangs that concept off (quiz v2 scopes by it). */
const QUIZ_COURSE = "rich-course-cs101";
/** The active student's first course, CS101, and the one term whose CS101
 *  offering has documents (db/seed_local_rich.py; study-guide.spec.ts). */
const COURSE_CS = "rich-course-cs101";
const GUIDE_TERM = "Fall 2025";
/** lib/useActiveSemester.ts's storage key: the term the Study pages scope to. */
const SEMESTER_KEY = "sapling_active_semester";
/** The one seeded study guide (db/seed_local_rich.py; study-guide.spec.ts). */
const SEEDED_GUIDE = { id: "rich-guide-cs-f25-mid", title: "Variables, control flow and functions" };

/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_PROBE_PROMPT */
const LOOP_PROBE_PROMPT = "[e2e-loop] Check item: type the e2e grader's correct token to be marked correct.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_GRADER_CORRECT_TOKEN */
const GRADER_CORRECT_TOKEN = "E2E_GRADER_CORRECT";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_HINT_BODY */
const LOOP_HINT_BODY = "Reread the item and name the one thing it wants you to state.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_FEEDBACK_BODY */
const LOOP_FEEDBACK_BODY = "Look at which part of the item your answer addressed.";
/** A genuine attempt that never carries the correct token (learn-loop.spec.ts). */
const WORKING_ATTEMPT = "working: I think it is the value the item names";

const LOOP_TIMEOUT_MS = 240_000;
const QUIZ_TIMEOUT_MS = 180_000;
const STUDY_TIMEOUT_MS = 180_000;
const GENERATE_TIMEOUT = 60_000;

/** An `mc_reason` pose for the routed multiple-choice cards (stored-order
 *  options, none marked correct — A22). */
const MC_OPTIONS = [
  { letter: "A", text: "It writes a value in base ten." },
  { letter: "B", text: "It writes a value in base two, one bit per place." },
  { letter: "C", text: "It stores a negative number by inverting and adding one." },
];
const MC_PROMPT = "[a11y] Which statement describes a binary number?";

test.use({ contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("sapling_disclaimer_ack", "true");
  });
});

/** A second signed-in context (reduced motion, AI notice acknowledged). */
async function signIn(browser: Browser, userId: string, name: string) {
  const context = await browser.newContext({
    storageState: await mintStorageState(userId, name),
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    window.localStorage.setItem("sapling_disclaimer_ack", "true");
  });
  return { context, page: await context.newPage() };
}

test("dashboard", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByTestId("dashboard-plan")).toBeVisible();
  // The desktop dashboard is the graph stage (#949): scan it once its graph
  // and mastery key are in.
  await expect(page.getByTestId("dashboard-stage-graph")).toBeVisible();
  await expect(page.getByTestId("dashboard-stage-key")).toBeVisible();
  await expectAccessible(page, "dashboard");
});

test("shell: on a phone, the nav bar and its menu open", async ({ page }) => {
  // The side rail is the one layout; a phone has no room for it and gets
  // PhoneNav's bar instead.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  // The greeting types itself out. The line varies with the hour and the day
  // (lib/greeting.ts); every one ends with the name. Its accessible name
  // leaves out the typing caret.
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(/, Rich\??$/);
  await expectAccessible(page, "shell: phone");
  const menu = page.getByRole("button", { name: /^Navigation menu/ });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expectAccessible(page, "shell: phone, navigation menu open");
});

test("library", async ({ page }) => {
  await page.goto("/library");
  const doc = page.locator('[data-testid^="library-doc-"]').first();
  await expect(doc).toBeVisible();
  await expectAccessible(page, "library: documents");
  // v2 (#717): a document's details are the dialog its "⋯" opens, with the
  // next-steps links (W8.1) inside it.
  await doc.getByRole("button", { name: "Details and actions" }).click();
  await expect(page.getByTestId("library-doc-menu")).toBeVisible();
  await expectAccessible(page, "library: document details");
  // Top edge, clear of the side rail: the framed shell's rail (z 40) sits
  // over the dialog's scrim (z 30) in the left corner.
  await page.mouse.click(700, 5);
  await expect(page.getByTestId("library-doc-menu")).toBeHidden();
  // The Upload button opens a menu (the picker and the uploader's dialog sit
  // behind a native file chooser).
  await page.getByTestId("library-upload").click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expectAccessible(page, "library: upload menu");
});

/**
 * A document's page (components/library/document/). The slot keeps no files
 * (no object store), so the file and the reading are answered here: the scan
 * is of the screens, and library-document.spec.ts is the journey.
 */
test("library: a document's page", async ({ page }) => {
  const id = "rich-doc-cs-syllabus";
  let state = "stored";
  await page.route(`**/api/documents/user/${USER_ACTIVE}`, async route => {
    const res = await route.fetch();
    const body = (await res.json()) as { documents: { id: string }[] };
    await route.fulfill({
      response: res,
      json: { ...body, documents: body.documents.map(d => (d.id === id ? { ...d, has_original: state === "stored", original_state: state } : d)) },
    });
  });
  await page.route(`**/api/documents/doc/${id}/original`, route =>
    route.fulfill({ path: path.join(__dirname, "fixtures", "upload-journey.pdf"), contentType: "application/pdf" }));
  await page.route(`**/api/documents/doc/${id}/rerun`, route => {
    const frame = (event: string, step: string, data: unknown) =>
      `event: ${event}\ndata: ${JSON.stringify({ type: event, step, message: "", data })}\n\n`;
    return route.fulfill({
      contentType: "text/event-stream",
      body: frame("result", "finalize", { rerun: { added: ["Recursion"], kept: ["Control Flow"], not_found: ["Variables and Types"] } })
        + frame("status", "done", { document_id: id }),
    });
  });

  await page.goto(`/library/${id}`);
  await expect(page.getByTestId("library-document-pages").locator("canvas").first()).toBeVisible();
  await expectAccessible(page, "library document: pages");
  await page.getByTestId("library-document-read-again").click();
  await expect(page.getByTestId("library-document-confirm")).toBeVisible();
  await expectAccessible(page, "library document: read again");
  await page.getByTestId("library-document-confirm-go").click();
  await expect(page.getByTestId("library-document-changed")).toBeVisible();
  await expectAccessible(page, "library document: what changed");

  state = "missing";
  await page.reload();
  await expect(page.getByTestId("library-document-add")).toBeVisible();
  await expectAccessible(page, "library document: no file");

  await page.setViewportSize({ width: 390, height: 844 });
  await expectAccessible(page, "library document: phone");
});

/**
 * The Study hub (components/study/StudyHub.tsx) on the student's first course,
 * CS101, with the loop's review rows in its rail (screens/Study.tsx), and each
 * panel it opens. Its exam tabs and its course field are checked from the
 * keyboard on the way.
 */
async function scanStudyHub(page: Page) {
  await page.goto("/study");
  await expect(page.getByTestId("readiness-pct")).toHaveText(/^\d+ of \d+ concepts? ready$/, { timeout: 30_000 });
  await expect(page.getByTestId("concept-list").getByTestId(`tile-${QUIZ_NODE}`)).toBeVisible();
  // The hub's Study tools (Quiz, Flashcards, Study guide); with a course
  // there is no Review box (owner, 2026-12-11).
  await expect(page.getByTestId("study-tools")).toBeVisible();
  await expect(page.getByTestId("study-reviews")).toHaveCount(0);
  await expectAccessible(page, "study: hub with its tools");

  // The course field (study/CoursePicker.tsx, the page's only listbox
  // trigger), opened from the keyboard; Escape closes it and focus stays on it.
  const coursePicker = page.locator('button[aria-haspopup="listbox"]');
  await expect(coursePicker).toContainText("CS101");
  await coursePicker.focus();
  await page.keyboard.press("Enter");
  const courses = page.getByRole("listbox", { name: "Courses" });
  await expect(courses).toBeVisible();
  await expectAccessible(page, "study: course picker open");
  await page.keyboard.press("Escape");
  await expect(courses).toHaveCount(0);
  await expect(coursePicker).toBeFocused();

  // The sidebar's "Edit dates" opens the dates editor on the course's dates.
  await page.getByRole("button", { name: "Edit dates" }).click();
  const dates = page.getByRole("dialog", { name: "Exams and deadlines" });
  await expect(dates).toBeVisible();
  await expectAccessible(page, "study: exams and deadlines editor");
  await dates.getByRole("button", { name: "Cancel" }).click();
  await expect(dates).toHaveCount(0);

  // A concept's "..." menu. Opening it selects the concept, so the concept
  // list highlights what it rests on and unlocks, and dims the rest.
  await page.getByTestId(`tile-actions-${QUIZ_NODE}`).click();
  const actions = page.getByRole("menu", { name: "Recursion actions" });
  await expect(actions).toBeVisible();
  await expectAccessible(page, "study: a concept's actions");
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);

  // The daily goal at the sidebar's foot opens its card in a dialog; the
  // card's editor is a radio group of presets.
  await page.getByTestId("daily-goal-compact").click();
  const goal = page.getByTestId("daily-goal");
  await goal.getByRole("button", { name: /^Daily goal: \d+ minutes\. Change daily goal$/ }).click();
  const presets = goal.getByRole("radiogroup", { name: "Daily goal, minutes a day" });
  await expect(presets).toBeVisible();
  await expectAccessible(page, "study: daily goal editor");
  await page.keyboard.press("Escape");
  await expect(presets).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(goal).toHaveCount(0);

  // The sidebar's rows: "All concepts" is the selected one (aria-current);
  // picking a dated exam or quiz moves it there and scopes the page.
  const scopes = page.getByRole("navigation", { name: "What you are studying for" });
  await expect(scopes.getByRole("button", { name: /^All concepts/ })).toHaveAttribute("aria-current", "true");
  // The scope rows only: "Edit dates" sits on a list's head in the same nav.
  const rows = scopes.locator('[data-testid^="study-scope-"]');
  if ((await rows.count()) > 1) {
    await rows.nth(1).click();
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(scopes.getByRole("button", { name: /^All concepts/ })).not.toHaveAttribute("aria-current", "true");
    await expectAccessible(page, "study: an exam selected");
  }
}

/**
 * Study Guides (/study/guide, the hub's Study Guide tool): the home, its New
 * study guide dialog and the seeded guide open. Under the default "All
 * semesters" CS101 is its latest offering, which has no documents, so this
 * runs with the term whose offering has them (as study-guide.spec.ts does) and
 * puts the default back after.
 */
async function scanStudyGuides(page: Page) {
  // The epoch beside the label marks the choice as made on purpose: a bare
  // label for a term that has ended is a leftover, and the app clears it
  // (lib/useActiveSemester.ts).
  await page.evaluate(([key, term]) => {
    window.localStorage.setItem(key, term);
    window.localStorage.setItem(`${key}_epoch`, "pending");
  }, [SEMESTER_KEY, GUIDE_TERM]);
  await page.goto("/study/guide");
  const seededCard = page.getByTestId(`guides-card-${SEEDED_GUIDE.id}`);
  await expect(seededCard).toBeVisible({ timeout: 20_000 });
  await expectAccessible(page, "study: guides");

  await page.getByTestId("guides-new").click();
  const dialog = page.getByTestId("guide-new-dialog");
  await expect(dialog).toBeVisible();
  const classSelect = page.getByTestId("guide-new-class");
  await expect(classSelect).toBeEnabled();
  await expectAccessible(page, "study: new guide dialog");
  // The shared select (CustomSelect), open from the keyboard: the list takes
  // focus with an active option, and Escape hands focus back to its button
  // (and closes only the list, not the dialog around it).
  await classSelect.focus();
  await page.keyboard.press("ArrowDown");
  const classes = page.getByRole("listbox", { name: "Class" });
  await expect(classes).toBeFocused();
  await expect(classes).toHaveAttribute("aria-activedescendant", /.+/);
  await expectAccessible(page, "study: new guide, class list open");
  await page.keyboard.press("Escape");
  await expect(classes).toHaveCount(0);
  await expect(classSelect).toBeFocused();
  await expect(dialog).toBeVisible();
  // A class and the whole course: its materials and the planned outline.
  await classSelect.click();
  await page.getByTestId(`guide-new-class-option-${COURSE_CS}`).click();
  await page.getByTestId("guide-new-scope-option-course").click();
  await expect(page.getByTestId("guide-new-outline-section-0")).toBeVisible();
  await expect(page.getByTestId("guide-new-outline")).toHaveAttribute("aria-busy", "false");
  await expectAccessible(page, "study: new guide, a class chosen");
  await page.getByTestId("guide-new-cancel").click();
  await expect(dialog).toHaveCount(0);

  await seededCard.click();
  await expect(page.getByTestId("guide-title")).toHaveText(SEEDED_GUIDE.title, { timeout: 20_000 });
  await expect(page.getByTestId("guide-generating")).toHaveCount(0);
  await expectAccessible(page, "study: guide open");
  await page.evaluate((key) => {
    window.localStorage.removeItem(key);
    window.localStorage.removeItem(`${key}_epoch`);
  }, SEMESTER_KEY);
}

test("study and flashcards", async ({ page }) => {
  // A dozen scans over four pages: more than the default minute.
  test.setTimeout(STUDY_TIMEOUT_MS);
  await scanStudyHub(page);
  await scanStudyGuides(page);
  // The Flashcards list page (/flashcards), and its New flashcard set dialog.
  await page.goto("/flashcards");
  await expect(page.getByTestId("flashcards-due")).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, "study: flashcards");
  await page.getByTestId("flashcards-make-cards").click();
  const make = page.getByRole("dialog");
  await expect(make).toBeVisible();
  await expectAccessible(page, "study: flashcards, new set");
  await page.keyboard.press("Escape");
  await expect(make).toHaveCount(0);
});

test("notes", async ({ page }) => {
  await page.goto("/notetaker");
  await expect(page.getByRole("textbox", { name: "Untitled note" })).toBeVisible();
  await expectAccessible(page, "notes");
});

test("settings and a profile", async ({ page }) => {
  await page.goto("/settings");
  // Each tab's content, once loaded (the form waits on the settings read).
  const loaded: Record<string, () => ReturnType<Page["getByText"]>> = {
    profile: () => page.getByRole("button", { name: /Sign out/ }),
    cosmetics: () => page.getByRole("heading", { level: 2, name: "Cosmetics" }), // the tab is named Cosmetics too
    preferences: () => page.getByTestId("settings-font-size"), // the Text size row's pills
    notifications: () => page.getByTestId("settings-toggle-notification_email"),
    data: () => page.getByTestId("settings-analytics-toggle"),
  };
  for (const [tab, content] of Object.entries(loaded)) {
    await page.getByTestId(`settings-tab-${tab}`).click();
    await expect(content()).toBeVisible();
    if (tab === "data") await expect(content()).toBeEnabled();
    await expectAccessible(page, `settings: ${tab}`);
  }
  await page.goto(`/profile/${USER_SECOND}`);
  await expect(page.getByTestId("profile-add-friend").or(page.getByTestId("profile-friend-status"))).toBeVisible();
  await expectAccessible(page, "profile: another student");
});

test("connecting Claude: Settings before and after, the consent page and the notes Claude saved", async ({ page, browser }) => {
  const m = await mockMcp(page);
  await page.goto("/settings/connections");
  await expect(page.getByTestId("mcp-server-url")).toBeVisible();
  await expectAccessible(page, "claude: not connected");
  await page.getByTestId("mcp-connect").click();
  await expect(page.getByTestId("mcp-connect-steps")).toBeVisible();
  await expectAccessible(page, "claude: not connected, steps shown");
  await page.getByTestId("mcp-collapse").click();
  await expect(page.getByTestId("mcp-connect-collapsed")).toBeVisible();
  await expectAccessible(page, "claude: not connected, collapsed");

  m.connected = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("mcp-connected-banner")).toBeVisible();
  await expectAccessible(page, "claude: connected");
  await page.getByTestId("mcp-choose-courses").click();
  await page.getByTestId("mcp-courses-some").check();
  await expectAccessible(page, "claude: course picker");
  await page.getByTestId("mcp-courses-cancel").click();
  await page.getByTestId("mcp-disconnect").click();
  await expect(page.getByTestId("mcp-disconnect-dialog")).toBeVisible();
  await expectAccessible(page, "claude: disconnect confirm");
  await page.getByTestId("mcp-disconnect-cancel").click();
  await page.getByTestId("mcp-collapse").click();
  await expect(page.getByTestId("mcp-card-body")).toBeHidden();
  await expectAccessible(page, "claude: connected, collapsed");

  await page.goto("/connect/claude?request=req-a11y");
  await expect(page.getByTestId("mcp-consent-allow")).toBeVisible();
  await expectAccessible(page, "claude: consent");
  m.expired.add("req-old");
  await page.goto("/connect/claude?request=req-old");
  await expect(page.getByTestId("mcp-consent-expired")).toBeVisible();
  await expectAccessible(page, "claude: consent, expired");

  const out = await browser.newContext({ storageState: { cookies: [], origins: [] }, reducedMotion: "reduce" });
  const outPage = await out.newPage();
  await outPage.route("**/api/mcp/oauth/request/*", (route) => route.fulfill({ status: 401, json: { detail: "Not authenticated" } }));
  await outPage.goto("/connect/claude?request=req-a11y");
  await expect(outPage.getByTestId("mcp-consent-signed-out")).toBeVisible();
  await expectAccessible(outPage, "claude: consent, signed out");
  await out.close();

  await markNotesFromClaude(page, 1);
  await page.goto("/notetaker");
  await expect(page.getByTestId("mcp-note-review")).toBeVisible();
  await expectAccessible(page, "claude: notes, waiting for review");
  await page.getByTestId("mcp-notes-filter-claude").click();
  await page.getByTestId("mcp-note-keep").click();
  await expect(page.getByTestId("mcp-note-kept")).toBeVisible();
  await expectAccessible(page, "claude: notes, From Claude, kept");
});

test("quiz: the home, the Advanced panel, a question and a verdict", async ({ page }) => {
  test.setTimeout(QUIZ_TIMEOUT_MS);
  await page.goto(`/quiz?course=${QUIZ_COURSE}&concept=${QUIZ_NODE}&from=hub`);

  // The Quizzes page (in the Study shell): the green block's proposal, the
  // scores tile and the past quizzes.
  await expect(page.getByTestId("quiz-v2-start-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("quiz-v2-history")).toBeVisible();
  await expectAccessible(page, "quiz v2: home");

  // Adjust opens the full setup (the Start card) in a dialog.
  await page.getByTestId("quiz-v2-adjust").click();
  await expect(page.getByTestId("quiz-v2-setup-card")).toBeVisible();
  await expectAccessible(page, "quiz v2: adjust");

  await page.getByTestId("quiz-v2-advanced-open").click();
  // The link's concept arrives ticked: a checklist by unit, the files, the
  // length and the question mix, in a dialog.
  await expect(page.getByTestId(`quiz-v2-advanced-concept-${QUIZ_NODE}`)).toBeVisible();
  await expectAccessible(page, "quiz v2: advanced");
  await page.getByTestId("quiz-v2-advanced-cancel").click();
  await expect(page.getByTestId("quiz-v2-advanced")).toBeHidden();
  // "Copy an exam's format" is its own button on the Start card now, not a
  // switch inside the panel (2026-12-10).
  await page.getByTestId("quiz-v2-twin-open").click();
  await expect(
    page.getByTestId("quiz-v2-twin-files").or(page.getByTestId("quiz-v2-files-empty")),
  ).toBeVisible();
  await expectAccessible(page, "quiz v2: advanced, copy an exam's format");
  await page.getByTestId("quiz-v2-advanced-cancel").click();
  await expect(page.getByTestId("quiz-v2-advanced")).toBeHidden();

  // Function mode builds a quiz faster than the building screen can be
  // scanned, so it is held there until it has been.
  const building = await holdBuilding(page);
  // Cancel returned to the setup dialog: start from there.
  await page.getByTestId("quiz-v2-length-quick").click();
  await page.getByTestId("quiz-v2-setup-start").click();
  await expect(page.getByTestId("quiz-v2-loading")).toBeVisible();
  await expectAccessible(page, "quiz v2: generating");
  building.release();

  // Building opens on question 1 by itself: there is no screen between.
  await expect(page.getByTestId("quiz-v2-session")).toBeVisible({
    timeout: GENERATE_TIMEOUT,
  });
  await expectAccessible(page, "quiz v2: a question");

  // The three panels that open OVER a question. Each one is a surface a
  // student can land in with the keyboard and has to be able to leave the
  // same way, and each was added after the session's own scan existed.
  await page.getByTestId("quiz-v2-shortcuts-toggle").click();
  await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
  await expectAccessible(page, "quiz v2: the shortcut card");
  await page.getByTestId("quiz-v2-shortcuts-toggle").click();

  await page.getByTestId("quiz-v2-how-to").click();
  await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeVisible();
  await expectAccessible(page, "quiz v2: how to answer");
  await page.getByTestId("quiz-v2-how-to-close").click();

  // The guide has no button on the question screen (2026-12-10): G opens it.
  await page.keyboard.press("g");
  await expect(page.getByTestId("quiz-v2-guide")).toBeVisible();
  await expectAccessible(page, "quiz v2: the study guide drawer");
  await page.keyboard.press("Escape");

  // A dark control still takes the click and answers, in the app's toast
  // (a live region), which is scanned where it actually appears.
  // (`force`: Playwright will not click an `aria-disabled` control.)
  // (A locked Skip stays silent since 2026-12-10, its tooltip says why; an
  // unready Check is the control that still answers in a toast.)
  await page.getByTestId("quiz-v2-check").click({ force: true });
  const refused = page.getByRole("status").filter({ hasText: "Answer the question first." });
  await expect(refused).toBeVisible();
  await expectAccessible(page, "quiz v2: a refused control");
  await refused.getByRole("button", { name: "Dismiss notification" }).click();

  // The leave dialog is the one modal a student meets mid-session. Its
  // button is the back link, last in the top bar.
  await page.getByTestId("quiz-v2-leave").getByRole("button").click();
  await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
  await expectAccessible(page, "quiz v2: leave dialog");
  await page.getByTestId("quiz-v2-leave-stay").click();
});

test("admin: check-item review queue and key audit", async ({ browser }) => {
  const { context, page } = await signIn(browser, USER_ADMIN, "Ada Admin");
  try {
    await page.goto("/admin/check-items");
    await expect(page.getByTestId("admin-items")).toBeVisible();
    await expect(page.getByTestId("admin-items-count").or(page.getByTestId("admin-items-empty"))).toBeVisible();
    await expectAccessible(page, "admin: check-item queue");
    await page.getByTestId("admin-items-tab-audit").click();
    await expect(page.getByTestId("admin-audit")).toBeVisible();
    await expectAccessible(page, "admin: key audit");
  } finally {
    await context.close();
  }
});

/** Probe → plan, scanning the check-in question, an answered one kept in the
 *  conversation, and the plan. Easy items are answered right, harder ones
 *  missed, as the loop journey does (learn-loop.spec.ts::walkProbeAndPlan); a
 *  written answer is sent from the composer. Approving sends the first teach
 *  message. */
async function walkCheckInAndPlan(page: Page, cap: number, { approve = true }: { approve?: boolean } = {}) {
  const phase = page.getByTestId("loop-phase");
  const probeItem = liveProbe(page);
  await expect(probeItem).toContainText(LOOP_PROBE_PROMPT);
  await expectAccessible(page, "learn loop: check-in question");
  let answered = 0;
  while ((await phase.getAttribute("data-phase")) === "probe" && answered < cap) {
    const qh = await probeItem.getAttribute("data-question-hash");
    const difficulty = Number(await probeItem.getAttribute("data-difficulty"));
    await sendInComposer(page, difficulty === 1 ? GRADER_CORRECT_TOKEN : WORKING_ATTEMPT);
    answered += 1;
    await expect
      .poll(async () => (await phase.getAttribute("data-phase")) !== "probe" || (await showsAnotherItem(probeItem, qh)))
      .toBe(true);
    if (answered === 1 && (await phase.getAttribute("data-phase")) === "probe") {
      await expect(page.locator('[data-testid="loop-probe-item"][data-answered="true"]')).toHaveCount(1);
      await expectAccessible(page, "learn loop: an answered check-in question in the conversation");
    }
  }
  await expect(phase).toHaveAttribute("data-phase", "plan");
  await expect(page.getByTestId("artifact-card-plan")).toBeVisible(); // the plan's card in the chat
  await expectAccessible(page, "learn loop: plan");
  if (!approve) return;
  await page.getByTestId("loop-plan-approve").click();
  await expect(phase).toHaveAttribute("data-phase", "teach");
}

test("learning loop: a plan session's check-in, plan, teaching with the artifacts pane, the hint ladder, the verdict, a multiple-choice check, the wrap-up and the course page", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await page.goto("/learn");
    // the Tutor home: the message box, with the course's own starts under it,
    // and the Tutor sidebar (Courses, Plans, Chats)
    await expect(page.getByTestId("chat-home")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); // its focus: learn-keyboard.spec.ts
    await expect(page.getByTestId("chat-home-box")).toBeVisible();
    await expect(page.getByTestId("tutor-side-plans")).toBeVisible();
    await expectAccessible(page, "learn loop: the Tutor home");
    // a plan (New plan, as offered) and its session 1, in the plan's own sidebar
    await page.getByTestId("tutor-side-new-plan").click();
    await expect(page.getByTestId("new-plan")).toBeVisible();
    await expect(page.getByTestId("new-plan-column").first()).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page, "learn loop: New plan's concept grid");
    await page.getByTestId("new-plan-create-start").click();
    await expect(page.getByTestId("tutor-topbar")).toHaveAttribute("data-kind", "plan", { timeout: 30_000 });
    await expect(page.getByTestId("plan-sidebar")).toHaveAttribute("data-folded", "false");
    await walkCheckInAndPlan(page, Number(P.PROBE_SESSION_CAP), { approve: false });
    await expectAccessible(page, "learn loop: a plan session with its plan sidebar");
    await expect(page.getByTestId("loop-plan-v2")).toBeVisible();
    await expect(page.getByTestId("loop-plan-intro")).toBeFocused();
    await expect(page.getByTestId("loop-set-goal")).toHaveCount(1); // Change goal, in the plan
    // the goal editor: its concepts in one scrolling box under a search
    await page.getByTestId("loop-set-goal").click();
    await expect(page.getByTestId("loop-goal-targets")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search concepts" }).fill("a");
    await expectAccessible(page, "learn loop: the goal editor, searching its concepts");
    await page.getByTestId("loop-goal-cancel").click();
    await expect(page.getByTestId("loop-plan-approve")).toBeVisible();
    const phase = page.getByTestId("loop-phase");
    // Start this plan sends the first teach message itself
    await page.getByTestId("loop-plan-approve").click();
    await expect(phase).toHaveAttribute("data-phase", "teach");
    await passQuickGuess(page); // a plan session's segment may open on an ungraded guess
    await expect(page.getByTestId("loop-check-me")).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    // the session panel: the Artifacts button opens the pane, today's plan in it
    const pane = page.getByTestId("artifact-pane");
    await page.getByTestId("tutor-panel-toggle").click();
    await expect(pane).toBeVisible();
    await pane.getByTestId("artifact-row-plan").click();
    await expect(pane.getByTestId("artifact-plan")).toBeVisible();
    await expectAccessible(page, "learn loop: teaching, with the artifacts pane");
    // every artifact, then the knowledge map: it shows once opened
    await pane.getByTestId("artifact-pane-back").click();
    await expect(pane.getByTestId("artifact-row-plan")).toBeVisible();
    await pane.getByTestId("artifact-row-map").click();
    await expect(pane.getByTestId("artifact-pane-back")).toBeVisible();
    await expectAccessible(page, "learn loop: the artifacts pane, the concept map open");
    await pane.getByTestId("artifact-pane-back").click();

    // spec §13 A122: this novice's first check opens on its worked example: the ladder's first step.
    await page.getByTestId("loop-check-me").click();
    await expect(liveCheck(page)).toContainText(LOOP_PROBE_PROMPT);
    const card = liveCheckCard(page);
    await expect(card.getByTestId("loop-hint-ladder")).toContainText(LOOP_HINT_BODY, { timeout: 30_000 });
    await expect(card.getByTestId("loop-hint-reply")).toHaveAttribute("data-rung", /^[4-6]$/);
    // a plan session's check is a tutor turn (still graded: a state hook only)
    await expect(card).toHaveAttribute("data-graded", "true");
    // the worked steps end the design's ladder: "No more hints"
    await expect(page.getByTestId("loop-hint-button")).toHaveText("No more hints");
    await expectAccessible(page, "learn loop: a check with the hint ladder");

    await sendInComposer(page, `working: ${GRADER_CORRECT_TOKEN}`);
    await expect(phase).toHaveAttribute("data-phase", "feedback");
    await expect(page.getByTestId("loop-messages")).toContainText(LOOP_FEEDBACK_BODY, { timeout: 30_000 });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    // the answered check stays in the conversation; the verdict is quiet lines in the feedback turn
    const verdict = page.getByTestId("loop-verdict").last();
    await expect(verdict).toBeVisible();
    await expect(verdict).toContainText(/Right|Partly right|Not quite/);
    await expectAccessible(page, "learn loop: the verdict");

    // A multiple-choice card, from a routed pose (the seeded items are free
    // text). Fulfilled without reaching the server, so no item is posed there.
    await page.route("**/api/learn/loop/check/next", (route) =>
      route.fulfill({
        json: {
          phase: "check",
          check: { question_hash: "a11y-mc-pose", format: "mc_reason", difficulty: 1, prompt: MC_PROMPT, options: MC_OPTIONS },
        },
      }),
    );
    await page.getByTestId("loop-check-me").click();
    await expect(page.getByTestId("loop-attempt-option-B")).toBeVisible();
    await page.getByTestId("loop-attempt-option-B").click();
    await page.getByTestId("loop-check-confidence-fairly_sure").click();
    await expectAccessible(page, "learn loop: multiple-choice check");
    await page.unroute("**/api/learn/loop/check/next");

    await page.getByTestId("loop-close-button").click();
    await expect(phase).toHaveAttribute("data-phase", "close");
    await expect(page.getByTestId("loop-wrapup-v2")).toBeVisible();
    await expect(page.getByTestId("loop-close-headline")).toBeFocused();
    // the read-only bar stands where the composer was, with the way on
    await expect(page.getByTestId("loop-readonly-new-session")).toBeVisible();
    // the summary: its card on the wrap-up opens it in the pane (an artifact
    // opens only when asked for, owner 2026-12-01)
    await page.getByTestId("artifact-card-summary").click();
    await expect(page.getByTestId("artifact-summary")).toBeVisible();
    await expectAccessible(page, "learn loop: wrap-up");
    // the course page, from the bar's breadcrumb ("CS101 › <plan>"; the plan sidebar's back goes to the Tutor's home)
    await page.getByTestId("tutor-crumb-course").click();
    await expect(page.getByTestId("chat-course")).toBeVisible();
    await expectAccessible(page, "learn loop: course page");
  } finally {
    await context.close();
  }
});

// An exam in the Tutor: New session's "Prepare for <exam>", and the course
// page's Plan section (nothing on it is "due": the exam is planned for there). The seed links no topic
// to an exam (its checklist content is encrypted at rest), so the exam and
// its links are the server's own answers with one routed in: the scans check
// the markup, and nothing is written.
test("learning loop: an exam in the Tutor (Prepare, the course page's Plan)", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const nodes = (await queryRaw(
    `SELECT id, course_id FROM graph_nodes WHERE user_id = $1 AND course_id IS NOT NULL ORDER BY id`,
    [USER_LOOP],
  )) as { id: string; course_id: string }[];
  expect(nodes.length, "the loop student has concepts").toBeGreaterThan(0);
  const courseId = nodes[0].course_id;
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const exam = { id: "a11y-midterm", user_id: USER_LOOP, title: "Midterm 2", due_date: inDays(13), assignment_type: "exam", course_id: courseId };
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await page.route(`**/api/calendar/all/**`, (route) => route.fulfill({ json: { assignments: [exam] } }));
    await page.route(`**/api/calendar/upcoming/**`, (route) => route.fulfill({ json: { assignments: [exam] } }));
    const courseNodes = nodes.filter((n) => n.course_id === courseId);
    // the exam's concepts are the checklist's `assessment_concepts` (backend/services/assessment_links.py)
    await page.route(`**/api/topic-checklist/**/courses/**`, (route) => route.fulfill({ json: {
      course_id: courseId, semester: "", generated_at: null, needs_refresh: false, assessments: [], warnings: [], review_after_days: 7,
      topics: courseNodes.map((n, i) => ({
        id: `a11y-topic-${i}`, name: n.id, description: "", importance: 0.5, parent_id: null, prerequisite_ids: [], prerequisite_gaps: [],
        status: "not_started", checked: false, mastery_score: null, last_studied_at: null, review_reasons: [], priority: "normal",
        assessments: [], sources: [], node_id: n.id,
      })),
      assessment_concepts: { [exam.id]: courseNodes.map((n) => n.id) },
    } }));
    await page.goto("/learn");
    // New session offers the exam first
    const prepare = page.getByTestId("chat-suggest-prepare");
    await expect(prepare).toHaveText(/^Prepare for Midterm 2/);
    await expect(page.getByTestId("chat-suggestions").getByRole("button").first()).toHaveAttribute("data-testid", "chat-suggest-prepare");
    await expectAccessible(page, "milestones: New session's Prepare for the exam");
    // the course page plans for it: its Plan section (no plan yet), and its
    // right column (Recent concepts only once one is studied, then Course files)
    await page.getByTestId(`tutor-course-${courseId}`).click();
    await expect(page.getByTestId("chat-course")).toBeVisible();
    await expect(page.getByTestId("plan-empty")).toBeVisible();
    await expect(page.getByTestId("chat-course-files")).toBeVisible();
    await expectAccessible(page, "the course page's Plan, Chats, Artifacts and Concepts");
  } finally {
    await context.close();
  }
});

// A chat (board 11): what is typed on the Tutor home starts it, the student's
// words first (no check-in, no greeting); "Check me on <concept>" (the course
// concept the chat names) opens a quick check in it, answered in the answer
// box with a Hint, a Skip and Submit (tutor-chat.spec.ts walks it to its grade).
test("learning loop: a chat and its quick check", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await page.goto("/learn");
    await startTyped(page, "What is Two's Complement for?");
    await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat", { timeout: 30_000 });
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-phase", "teach");
    await expect(page.getByTestId("loop-probe-item")).toHaveCount(0);
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("tutor-messages")).toContainText("What is Two's Complement for?");
    await expect(page.getByTestId("tutor-messages")).not.toContainText("Nothing here is graded.");
    await expectAccessible(page, "a chat");
    await expect(page.getByTestId("loop-check-me")).toHaveText(/Check me on Two's Complement/i);
    await page.getByTestId("loop-check-me").click();
    await expect(liveCheckCard(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("loop-answer-box")).toBeVisible();
    await expect(page.getByTestId("loop-check-skip")).toBeVisible();
    await expectAccessible(page, "a chat with a quick check open");
  } finally {
    await context.close();
  }
});

// The calendar (redesigned, with an exam's Prepare): Agenda, an item opened, Month, Week, Semester, the empty state and
// the phone layout, each scanned. The dates are the design boards' own (the
// frozen test clock is Mar 11 2026), routed so no seeded row changes; an edit
// is routed too.
test("calendar redesign: every view, an item opened, empty and phone", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const [{ course_id: courseId }] = (await queryRaw(
    `SELECT o.course_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id WHERE e.user_id = $1 ORDER BY o.course_id LIMIT 1`,
    [USER_LOOP],
  )) as { course_id: string }[];
  const row = (id: string, title: string, due: string, type: string) =>
    ({ id, user_id: USER_LOOP, title, due_date: due, assignment_type: type, course_id: courseId, notes: "" });
  const dates = [
    row("cal-mid1", "Midterm Exam", "2026-03-02", "exam"), row("cal-hw7", "HW 7", "2026-03-12", "homework"),
    row("cal-q4", "Quiz 4", "2026-03-13", "quiz"), row("cal-mid2", "Midterm 2", "2026-03-20", "exam"),
    row("cal-mid3", "Midterm", "2026-03-30", "exam"), row("cal-prop", "Project proposal", "2026-03-31", "homework"),
    row("cal-prac", "Lab practical", "2026-04-01", "exam"),
    { ...row("cal-read", "Reading response", "", "homework"), due_date: null },
  ];
  let served: object[] = dates;
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await page.route(/\/api\/calendar\/all\//, (route) => route.fulfill({ json: { assignments: served } }));
    await page.route(/\/api\/calendar\/assignments\//, (route) => route.fulfill({ json: { updated: true, deleted: true } }));
    await page.goto("/calendar");
    const cal = page.getByTestId("calendar-v2");
    await expect(cal).toHaveAttribute("data-view", "agenda");
    await expect(page.getByTestId("calendar-item-cal-hw7")).toContainText("Tomorrow");
    await expect(page.getByTestId("calendar-prepare-cal-mid2")).toHaveAttribute("href", `/learn?course=${courseId}&milestone=cal-mid2`);
    await expect(page.getByTestId("calendar-undated")).toContainText("Reading response");
    await expectAccessible(page, "calendar: agenda");

    // an Agenda item opens in its row; Escape leaves editing, then closes the row
    const title = page.getByTestId("calendar-item-cal-mid2").getByRole("button", { name: /Midterm 2/ });
    await title.click();
    const expanded = page.getByTestId("calendar-expanded-cal-mid2");
    await expect(expanded).toBeVisible();
    await expect(title).toHaveAttribute("aria-expanded", "true");
    await expectAccessible(page, "calendar: an item opened");
    await expanded.getByTestId("calendar-card-edit").click();
    await expect(expanded.getByTestId("calendar-field-title")).toBeFocused();
    await expectAccessible(page, "calendar: editing an item");
    await page.keyboard.press("Escape");
    await expect(expanded.getByTestId("calendar-card-edit")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(expanded).toHaveCount(0);

    // a Month item opens as a card beside it, led by Prepare in the Tutor
    await page.getByTestId("calendar-view-month").click();
    const pill = page.getByTestId("calendar-pill-cal-mid2");
    await pill.click();
    const card = page.getByTestId("calendar-popover");
    await expect(card.getByTestId("calendar-card-prepare")).toHaveAttribute("href", `/learn?course=${courseId}&milestone=cal-mid2`);
    await expectAccessible(page, "calendar: an item's card");
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(pill).toBeFocused();

    for (const view of ["month", "week", "semester"] as const) {
      await page.getByTestId(`calendar-view-${view}`).click();
      await expect(cal).toHaveAttribute("data-view", view);
      await expectAccessible(page, `calendar: ${view}`);
    }
    await expect(page.getByTestId("calendar-semester")).toContainText("3 due, 2 exams");

    await page.getByTestId("calendar-view-agenda").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("calendar-agenda")).toBeVisible();
    await expectAccessible(page, "calendar: agenda on a phone");

    served = [];
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.reload();
    await expect(page.getByTestId("calendar-empty")).toBeVisible();
    await expectAccessible(page, "calendar: nothing on it yet");
  } finally {
    await context.close();
  }
});

// The redesigned calendar, every control clicked once, with motion ON (the
// other journeys run reduced): the course dropdown, the period header (its
// name first, then Today and the arrows) in each view, a day in the
// mini month, every way into an item's card, Add a date, Edit + Save, Delete,
// and the More menu. The writes are answered here; what is asserted is the
// request each control sends.
test("calendar redesign: every control, with motion on", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const [{ course_id: courseId }] = (await queryRaw(
    `SELECT o.course_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id WHERE e.user_id = $1 ORDER BY o.course_id LIMIT 1`,
    [USER_LOOP],
  )) as { course_id: string }[];
  const row = (id: string, title: string, due: string, type: string) =>
    ({ id, user_id: USER_LOOP, title, due_date: due, assignment_type: type, course_id: courseId, notes: "" });
  const dates = [
    row("cal-mid1", "Midterm Exam", "2026-03-02", "exam"), row("cal-hw7", "HW 7", "2026-03-12", "homework"),
    row("cal-q4", "Quiz 4", "2026-03-13", "quiz"), row("cal-mid2", "Midterm 2", "2026-03-20", "exam"),
    row("cal-mid3", "Midterm", "2026-03-30", "exam"),
    { ...row("cal-read", "Reading response", "", "homework"), due_date: null },
  ];
  const writes: { method: string; url: string; body: string | null }[] = [];
  // motion explicitly on: headless Chromium can report reduced motion by default
  const context = await browser.newContext({ storageState: await mintStorageState(USER_LOOP, "Lou Loop"), reducedMotion: "no-preference" });
  await context.addInitScript(() => { window.localStorage.setItem("sapling_disclaimer_ack", "true"); });
  const page = await context.newPage();
  try {
    await page.route(/\/api\/calendar\/all\//, (route) => route.fulfill({ json: { assignments: dates } }));
    await page.route(/\/api\/calendar\/(save|assignments\/)/, (route) => {
      const r = route.request();
      writes.push({ method: r.method(), url: r.url(), body: r.postData() });
      return route.fulfill({ json: { saved_count: 1, updated: true, deleted: true } });
    });
    await page.goto("/calendar");
    const cal = page.getByTestId("calendar-v2");
    await expect(cal).toHaveAttribute("data-view", "agenda");

    // motion is on: a view arrives with its enter animation and settles opaque
    const view = cal.locator("[class*=viewEnter]");
    await expect.poll(() => view.evaluate((el) => getComputedStyle(el).animationName)).toContain("viewIn");
    await expect.poll(() => view.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");

    // the course dropdown: untick hides, All courses restores, Escape closes and hands focus back
    const courses = page.getByTestId("calendar-courses");
    await expect(courses).toHaveText("All courses");
    await courses.click();
    const menu = page.getByTestId("calendar-courses-menu");
    await expect(menu).toBeVisible();
    // ui/Menu's entrance (the app's fade-in)
    await expect.poll(() => menu.evaluate((el) => getComputedStyle(el).animationName)).toContain("fade-in");
    const course = page.getByTestId(`calendar-course-${courseId}`);
    await expect(course).toHaveAttribute("aria-checked", "true");
    await course.click();
    // a tick keeps the list open
    await expect(menu).toBeVisible();
    await expect(course).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("calendar-item-cal-hw7")).toHaveCount(0);
    await expect(courses).toHaveText(/0 of 1 courses/);
    await page.getByTestId("calendar-course-all").click();
    await expect(page.getByTestId("calendar-item-cal-hw7")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(courses).toBeFocused();

    // the earlier dates, then a day in the mini month opens its week (the
    // week strip does the same on a phone; it is hidden at this width)
    await page.getByTestId("calendar-earlier").click();
    await expect(page.getByTestId("calendar-item-cal-mid1")).toBeVisible();
    await page.getByTestId("calendar-mini").getByRole("button", { name: /Fri Mar 13/ }).click();
    await expect(cal).toHaveAttribute("data-view", "week");
    await expect(page.getByTestId("calendar-period")).toHaveText("Mar 9 – 15");

    // each view's header, as a calendar app's: the period's name first, then Today ‹ ›
    const order = async () => page.evaluate(() => ["calendar-period", "calendar-today", "calendar-prev", "calendar-next"]
      .map((id) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().left));
    for (const [v, start, back, ahead] of [
      ["week", "Mar 9 – 15", "Mar 2 – 8", "Mar 16 – 22"],
      ["month", "March 2026", "February 2026", "April 2026"],
      ["semester", "Mar 2 – Apr 26", "Feb 2 – Mar 29", "Mar 30 – May 24"],
    ] as const) {
      await page.getByTestId(`calendar-view-${v}`).click();
      await expect(cal).toHaveAttribute("data-view", v);
      const period = page.getByTestId("calendar-period");
      await expect(period).toHaveText(start);
      const xs = await order();
      expect(xs, `${v}: name, then Today ‹ ›`).toEqual([...xs].sort((a, b) => a - b));
      await page.getByTestId("calendar-prev").click();
      await expect(period).toHaveText(back);
      await page.getByTestId("calendar-today").click();
      await expect(period).toHaveText(start);
      await page.getByTestId("calendar-next").click();
      await expect(period).toHaveText(ahead);
      await page.getByTestId("calendar-today").click();
    }

    // every way into an item's card: a semester mark, a month pill, a week pill;
    // Escape closes it and hands focus back to what opened it
    const panel = page.getByTestId("calendar-panel");
    const card = page.getByTestId("calendar-popover");
    const opens = [
      ["semester", page.getByTestId("calendar-mark-cal-mid2"), "Midterm 2"],
      ["month", page.getByTestId("calendar-pill-cal-q4"), "Quiz 4"],
      ["week", page.getByTestId("calendar-pill-cal-hw7"), "HW 7"],
    ] as const;
    for (const [v, opener, name] of opens) {
      await page.getByTestId(`calendar-view-${v}`).click();
      await opener.click();
      await expect(card.getByTestId("calendar-card-title")).toHaveText(name);
      await expect.poll(() => card.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
      await page.keyboard.press("Escape");
      await expect(card).toHaveCount(0);
      await expect(opener).toBeFocused();
    }

    // an undated assignment: No date yet → Set a date opens its form; saving sends the date
    await page.getByTestId("calendar-view-agenda").click();
    await page.getByTestId("calendar-undated").getByRole("button", { name: /Set a date for Reading response/ }).click();
    await expect(page.getByTestId("calendar-field-date")).toHaveValue("");
    await page.getByTestId("calendar-field-date").fill("2026-03-25");
    await page.getByTestId("calendar-panel-save").click();
    await expect.poll(() => writes.find((w) => w.method === "PATCH" && w.url.includes("cal-read"))?.body ?? "").toContain("2026-03-25");
    await expect(panel).toHaveCount(0);

    // in an Agenda row: Edit + Save sends a PATCH; Delete (in Edit) asks once, then sends a DELETE
    await page.getByTestId("calendar-view-agenda").click();
    await page.getByTestId("calendar-item-cal-mid2").getByRole("button", { name: /Midterm 2/ }).click();
    const expanded = page.getByTestId("calendar-expanded-cal-mid2");
    await expanded.getByTestId("calendar-card-edit").click();
    await expanded.getByTestId("calendar-field-title").fill("Midterm 2 (room 101)");
    await expanded.getByTestId("calendar-card-save").click();
    await expect.poll(() => writes.find((w) => w.method === "PATCH" && w.url.includes("cal-mid2"))?.body ?? "").toContain("Midterm 2 (room 101)");
    await expanded.getByTestId("calendar-card-edit").click();
    const del = expanded.getByTestId("calendar-card-delete");
    await del.click();
    await expect(del).toHaveAttribute("aria-label", "Click again to delete");
    await del.click();
    await expect.poll(() => writes.some((w) => w.method === "DELETE" && w.url.includes("cal-mid2"))).toBe(true);
    await expect(expanded).toHaveCount(0);

    // More: Add a date sends a POST; the menu's other items are there
    await page.getByTestId("calendar-more").click();
    await expect(page.getByTestId("calendar-more-menu")).toContainText("Export as CSV");
    await page.getByTestId("calendar-add-date").click();
    await expect(page.getByRole("heading", { name: "Add a date" })).toBeVisible();
    await expect(panel.getByTestId("calendar-field-title")).toBeFocused();
    await page.getByTestId("calendar-field-title").fill("Reading quiz");
    await page.getByTestId("calendar-field-date").fill("2026-03-18");
    await page.getByTestId("calendar-panel-save").click();
    await expect.poll(() => writes.find((w) => w.method === "POST")?.body ?? "").toContain("Reading quiz");
    await expect(panel).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("learning loop: a segment's ungraded guess and a self-explanation prompt (A138, A139)", async ({ browser }) => {
  test.setTimeout(LOOP_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await startTopicSession(page); // a plan-less session (the home's box starts a chat)
    await walkCheckInAndPlan(page, Number(P.PROBE_SESSION_CAP), { approve: false });
    // a fresh multiple-choice pool for the segment's guess, added after the check-in
    await seedTeachPromptItems();
    await page.getByTestId("loop-plan-approve").click();
    await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-phase", "teach");
    await expect(page.getByTestId("loop-prequestion-options")).toBeVisible();
    await page.getByTestId("loop-prequestion-option-B").click();
    await expectAccessible(page, "learn loop: a segment's ungraded guess");

    await page.getByTestId("loop-prequestion-no-idea").click();
    await expect(page.getByTestId("loop-prequestion")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 30_000 });
    // spec §13 A122: the first check opens on its worked example, whose hint asks "why"
    await page.getByTestId("loop-check-me").click();
    await expect(page.getByTestId("loop-self-explain")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("loop-hint-button")).toBeVisible();
    await expectAccessible(page, "learn loop: a self-explanation prompt");
  } finally {
    await context.close();
  }
});

/** spec §13 A128's preparing note, from a routed check-in. */
async function stubDegradedNotes(page: Page) {
  await page.route("**/api/learn/loop/probe/next", (route) =>
    route.fulfill({ json: { done: true, phase: "plan", no_check_items: true, preparing: true } }),
  );
  // The stubbed check-in never reaches the server, so the lazily started session
  // is never materialised (the first real /probe/next does that). The server's
  // plan read then rightly answers 404 "Session not found", which Tutor V2 shows
  // as a lost session (#866 K26), so the plan read is answered here too.
  await page.route(
    (url) => url.pathname.endsWith("/api/learn/loop/plan"),
    (route) => route.fulfill({ json: { concepts: [], order: [], phase: "plan" } }),
  );
}

// What the session says about itself is said by the tutor in the conversation,
// each note a turn where it happened (owner, 2026-12-05: no notice box over the
// log): the pause, the preparing note. Each is scanned in the log.
test("learning loop: the budget pause and the degraded-mode notes", async ({ browser }) => {
  const capped = await signIn(browser, USER_CAPPED, "Casey Cap");
  try {
    const { page } = capped;
    await stubDegradedNotes(page);
    await startTopicSession(page); // a plan-less session: its check-in is what is stubbed
    await expect(page.getByTestId("tutor-messages").getByTestId("loop-budget-paused")).toBeVisible();
    await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-phase", "plan");
    await expectAccessible(page, "learn loop: paused, said in the conversation");
  } finally {
    await capped.context.close();
  }
  const loop = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    const { page } = loop;
    await stubDegradedNotes(page);
    await startTopicSession(page); // a plan-less session: its check-in is what is stubbed
    const log = page.getByTestId("tutor-messages");
    await expect(log.getByTestId("loop-preparing-items")).toBeVisible();
    await expectAccessible(page, "learn loop: preparing questions");
  } finally {
    await loop.context.close();
  }
});

// Review in Study: with reviews due, the hub's Flashcards card says so and its
// "Review now" opens the queue in the hub's modal, with the review head (the
// title, a chip per course and All courses, "n of m").
test("review queue: the Flashcards card's Review now, then in its modal a flashcard, its answer, the rated result and a multiple-choice check", async ({ browser }) => {
  const { context, page } = await signIn(browser, USER_CAPPED, "Casey Cap");
  try {
    await page.goto("/study");
    const review = page.getByTestId("study-tool-review");
    await expect(review).toBeVisible();
    await expect(page.getByTestId("study-tool-status-cards")).toHaveText(/^\d+ reviews? due · ~ \d+ min$/);
    await expect(page.getByTestId("review-due-panel")).toHaveCount(0); // nothing on top of the hub
    await expectAccessible(page, "review: the hub, its Flashcards card with reviews due");
    await review.click();
    const dialog = page.getByRole("dialog", { name: "Review" });
    await expect(dialog.getByTestId("review-item")).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await expect(dialog.getByTestId("review-progress")).toHaveText(/^1 of \d+$/);
    await expectAccessible(page, "review: a flashcard, the queue in its modal");
    await dialog.getByTestId("review-flip").click();
    await expect(dialog.getByTestId("review-rate-3")).toBeVisible();
    await expectAccessible(page, "review: the flashcard's answer");
    await dialog.getByTestId("review-rate-3").click();
    await expect(dialog.getByTestId("review-hint")).toBeVisible();
    await expectAccessible(page, "review: rated");

    // A multiple-choice check, from a routed item (the seeded items are free
    // text). Fulfilled without reaching the server, so nothing is served there.
    await page.route("**/api/learn/loop/review/next*", (route) =>
      route.fulfill({
        json: {
          item: {
            kind: "check", id: "a11y-review-mc", cost_s: 60, sr: { stage: "acquire", correct: 0, target: 1 },
            concept_name: "Binary Numbers", format: "mc_reason", difficulty: 1, prompt: MC_PROMPT, options: MC_OPTIONS,
          },
          remaining_budget_s: 600,
          session_id: "a11y-review-session",
          retention_target: 0.9,
          due_total: 1,
          in_budget: 1,
        },
      }),
    );
    await dialog.getByTestId("review-next").click();
    await expect(dialog.getByTestId("review-option-B")).toBeVisible();
    await dialog.getByTestId("review-option-B").check();
    await dialog.getByTestId("review-confidence-sure").click();
    // #866 Z29: under Tailwind's preflight an unstyled textarea has no border or
    // fill; the reason box is a visible, labelled field
    const reasonBox = dialog.getByRole("textbox", { name: "In one sentence: why?" });
    await expect(reasonBox).toBeVisible();
    expect(await reasonBox.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("1px");
    await expectAccessible(page, "review: a multiple-choice check");
    await page.unroute("**/api/learn/loop/review/next*");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // The one due card is answered, so Review now goes once the count
    // refreshes (#1030: the card's link shows only with reviews due), and
    // the focus it got back from the modal moves to what took its place.
    await expect(review).toHaveCount(0);
    await expect(page.getByTestId("study-tool-home-cards")).toBeFocused();
  } finally {
    await context.close();
  }
});

test("retention check: opened with nothing eligible yet", async ({ browser }) => {
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    // The hub with a course has no Review box (owner, 2026-12-11): the
    // check opens from its deep link, in the hub's modal.
    await page.goto(`/study?retention-course=${COURSE_CS}`);
    const dialog = page.getByRole("dialog", { name: "Retention check" });
    await expect(dialog.getByTestId("retention-open")).toBeEnabled();
    // #866 Z29: the course picker is a visible field, not a borderless select
    expect(await page.getByTestId("retention-course").evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("1px");
    await expectAccessible(page, "review: retention check entry, in its modal");
    await dialog.getByTestId("retention-open").click();
    await expect(dialog.getByTestId("retention-empty")).toBeVisible();
    await expectAccessible(page, "review: retention check, none eligible");
  } finally {
    await context.close();
  }
});

// ── A school and courses of the student's own ─────────────────────────────

/** Onboarding from the start to the school screen (onboarding-guided.spec.ts's walk). */
async function onboardingToSchool(page: Page) {
  const next = page.getByTestId("onboarding-continue");
  await page.goto("/onboarding");
  await expect(page.getByTestId("onboarding-name")).toBeVisible({ timeout: 15_000 });
  await expect(next).toBeEnabled({ timeout: 15_000 });
  await next.click();
  const dob = (part: string) => page.getByTestId(`onboarding-dob-${part}`);
  await page.getByTestId("onboarding-dob").click();
  await dob("year").click();
  await dob("year-2000").click();
  await dob("month").click();
  await dob("month-6").click();
  await dob("day-15").click();
  await next.click();
  await expect(page.getByTestId("onboarding-school-bu")).toBeVisible();
}

test("onboarding: another school, its typed courses, and a course that isn't listed", async ({ browser }) => {
  const { context, page } = await signIn(browser, USER_NEW, "Rich New");
  const next = page.getByTestId("onboarding-continue");
  try {
    await onboardingToSchool(page);
    await page.getByTestId("onboarding-school-missing").click();
    const schoolName = page.getByTestId("onboarding-school-name");
    await expect(schoolName).toBeFocused();
    await schoolName.fill("University of Michigan");
    await expect(next).toBeEnabled();
    await expectAccessible(page, "onboarding: my school isn't listed, its name");

    await next.click();
    await page.getByTestId("onboarding-year").click();
    await page.getByTestId("onboarding-year-junior").click();
    await next.click();
    // Another school: no catalog search, the typed-course form open.
    await expect(page.getByTestId("onboarding-custom-course-name")).toBeVisible();
    await expect(page.getByTestId("onboarding-course-search")).toHaveCount(0);
    await page.getByTestId("onboarding-custom-course-code").fill("CHEM 130");
    await page.getByTestId("onboarding-custom-course-name").fill("General Chemistry");
    await page.getByTestId("onboarding-custom-course-add").click();
    await expect(page.getByTestId("onboarding-courses-picked")).toContainText("General Chemistry");
    await expectAccessible(page, "onboarding: courses at another school, one typed");

    // Back to the school, Boston University this time: the catalog, and the
    // form behind "Add a course that isn't listed".
    await page.getByTestId("onboarding-back").click();
    await page.getByTestId("onboarding-back").click();
    await page.getByTestId("onboarding-school-bu").click();
    await next.click();
    await next.click();
    await expect(page.getByTestId("onboarding-course-search")).toBeVisible();
    await page.getByTestId("onboarding-custom-course-toggle").click();
    await expect(page.getByTestId("onboarding-custom-course-name")).toBeVisible();
    await expectAccessible(page, "onboarding: courses at Boston University, a course that isn't listed open");
  } finally {
    await context.close();
  }
});

/** The Courses & Semesters hub, opened from the dashboard (semester-rollover.spec.ts). */
async function openCoursesHub(page: Page) {
  await page.goto("/dashboard");
  await expect(page.getByTestId("dashboard-course-rows")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("dashboard-courses-manage").click();
  await expect(page.getByTestId("manage-courses-custom-name")).toBeVisible();
}

test("courses hub: add your own course, beside the catalog and on its own", async ({ page }) => {
  await openCoursesHub(page);
  await expect(page.getByTestId("manage-courses-search")).toBeVisible();
  await page.getByTestId("manage-courses-custom-name").fill("Directed Study");
  await expectAccessible(page, "courses hub: add your own course beside the catalog");

  // A student who typed their own school and holds only courses of their
  // own: their profile and courses are routed (fetched, then changed), and
  // the hub offers no catalog.
  await page.route(new RegExp(`/api/profile/${USER_ACTIVE}(\\?.*)?$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), school_name: "University of Michigan" } });
  });
  await page.route(new RegExp(`/api/graph/${USER_ACTIVE}/courses(\\?.*)?$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { courses?: object[] };
    await route.fulfill({ response, json: { ...body, courses: (body.courses ?? []).map((c) => ({ ...c, custom: true })) } });
  });
  await openCoursesHub(page);
  await expect(page.getByTestId("manage-courses-search")).toHaveCount(0);
  await expectAccessible(page, "courses hub: add your own course, no catalog");
});

test("upload dialog: a search with no match offers the text as your own course", async ({ page }) => {
  await page.goto("/calendar");
  await page.getByTestId("calendar-import-syllabus").click();
  await expect(page.getByTestId("upload-modal")).toBeVisible();
  await page.getByTestId("upload-modal-course-search").fill("Zzyzx Seminar");
  await expect(page.getByTestId("upload-modal-course-add-own")).toBeVisible({ timeout: 15_000 });
  await expectAccessible(page, "upload dialog: add as your own course");
});

/**
 * Keep uploaded originals (#1087 step 9): the rights notice and its
 * confirmation, in the Library's "Where Does This Belong?" dialog and in the
 * upload modal, before a first upload. Nothing is uploaded.
 */
test("upload rights notice: the Library dialog and the upload modal, asking", async ({ page }) => {
  const fixture = path.join(__dirname, "fixtures", "upload-journey.pdf");
  await forgetUploadRights(page, USER_ACTIVE);

  await page.goto("/library");
  await expect(page.getByTestId("library-upload")).toBeEnabled();
  await page.getByTestId("library-upload-input").setInputFiles(fixture);
  const where = page.getByTestId("library-upload-where");
  await expect(where).toBeVisible();
  await expect(page.getByTestId("library-upload-rights-confirm")).toBeVisible();
  await expectAccessible(page, "library upload dialog: rights notice");
  await where.getByRole("button", { name: "Cancel" }).click();
  await expect(where).toBeHidden();

  await page.goto("/calendar");
  await page.getByTestId("calendar-import-syllabus").click();
  await expect(page.getByTestId("upload-modal")).toBeVisible();
  await page.getByTestId("upload-modal-file-input").setInputFiles(fixture);
  await expect(page.getByTestId("upload-modal-rights-confirm")).toBeVisible();
  await expectAccessible(page, "upload modal: rights notice");
});
