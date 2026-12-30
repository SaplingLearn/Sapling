/**
 * Journeys: a student opens an upload, sees the file itself, and asks for
 * notes; works across tabs; and has the same notes open in two windows.
 *
 * With flag `library_workspace` a document has no notes until the student asks.
 * What the unit tests cannot see: the real file drawn from the real bytes, the
 * notes arriving a section at a time over a real stream, and what the database
 * holds after Stop.
 *
 * Selectors: the `library-*` / `original-*` / `notes-*` testids
 * (docs/frontend-testids.md).
 */
import { expectAccessible } from "./support/a11y";
import { queryRaw, setFlagDefault } from "./support/db";
import { expect, test } from "./support/fixtures";
import { uploadSource } from "./support/library";

const FIRST = "1. What a Determinant Measures";
const LAST = "Questions to Review";

const notesRows = (id: string) =>
  queryRaw("SELECT draft_part FROM document_notes WHERE document_id = $1", [id]) as
    Promise<{ draft_part: number | null }[]>;

test.beforeEach(async () => { await setFlagDefault("library_workspace", "on"); });

test("one click opens the file; notes are written on request, stopped and finished", async ({ page }) => {
  // An upload, a paced draft in two runs and a reload, after the database reset.
  test.setTimeout(180_000);
  const id = await uploadSource(page);
  const row = page.getByTestId(`library-doc-${id}`);
  await expect(row.getByTestId("library-notes-mark")).toHaveCount(0);

  // ── The original ──────────────────────────────────────────────────────
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/library/${id}$`));
  const pages = page.getByTestId("library-document-pages");
  await expect(pages).toContainText("The determinant of a square matrix", { timeout: 30_000 });
  await expect(page.getByTestId("library-document-notes")).toHaveText(/Create Notes/);
  expect(await notesRows(id), "looking at a file writes nothing").toHaveLength(0);
  await expectAccessible(page, "original");

  // ── Found in the file, and larger ─────────────────────────────────────
  await page.keyboard.press("Control+f");
  await expect(page.getByTestId("original-find-input")).toBeFocused();
  await page.keyboard.type("determinant");
  await expect(page.getByTestId("original-find-count")).toHaveText(/^1 of \d+$/);
  await expect(pages.locator("[data-testid=original-find-mark][data-now]").first()).toBeInViewport();
  await expectAccessible(page, "original, find");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("original-find-input")).toHaveCount(0);
  const width = async () => (await pages.locator("canvas").first().boundingBox())!.width;
  const fitted = await width();
  await page.getByTestId("original-zoom").click();
  await page.getByRole("menuitemradio", { name: "200%" }).click();
  await expect.poll(width).toBeGreaterThan(fitted * 1.5);

  // ── Written while the student watches, and stopped ────────────────────
  await page.getByTestId("library-document-notes").click();
  const editor = page.getByTestId("notes-editor");
  await expect(page.getByTestId("notes-writing")).toBeVisible({ timeout: 30_000 });
  await expect(editor.getByText("signed volume").first()).toBeVisible({ timeout: 30_000 });
  await expect(editor).toHaveAttribute("contenteditable", "false");
  expect(new URL(page.url()).search, "a reload must not ask again").toBe("");
  await page.getByTestId("notes-stop").click();
  await expect(page.getByTestId("notes-unfinished")).toBeVisible({ timeout: 30_000 });
  await expect(editor.getByText(LAST)).toHaveCount(0);
  expect((await notesRows(id))[0].draft_part).toBe(1);
  await expectAccessible(page, "notes, unfinished");

  // ── Carried on, without a section twice ───────────────────────────────
  await page.getByTestId("notes-continue").click();
  await expect(page.getByTestId("notes-unfinished")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("notes-writing")).toHaveCount(0, { timeout: 60_000 });
  await expect(editor.getByRole("heading", { name: LAST })).toHaveCount(1);
  await expect(editor.getByRole("heading", { name: FIRST })).toHaveCount(1);
  await expect(editor).toHaveAttribute("contenteditable", "true");
  expect((await notesRows(id))[0].draft_part).toBeNull();
  await page.reload();
  await expect(editor.getByRole("heading", { name: LAST })).toHaveCount(1, { timeout: 30_000 });

  // ── Between the two, and the Library's mark ───────────────────────────
  await page.getByTestId("notes-original").click();
  await expect(page.getByTestId("library-document-notes")).toHaveText(/Open Notes/, { timeout: 30_000 });
  await expect(page.getByTestId("back-link"), "the plus brings up the Library").toBeHidden();
  await page.getByTestId("workspace-add").click();
  await row.getByTestId("library-notes-mark").click();
  await expect(page).toHaveURL(new RegExp(`/library/${id}/notes$`));
});

test("a document with too little to read offers a blank page, not an error to retry", async ({ page }) => {
  const id = "rich-doc-bio-studyguide";
  await queryRaw("DELETE FROM document_notes WHERE document_id = $1", [id]);
  await page.goto(`/library/${id}/notes`);
  await expect(page.getByTestId("notes-offer")).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, "notes, offered");
  await page.getByTestId("notes-create").click();
  await expect(page.getByTestId("notes-offer").getByRole("alert")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("notes-create")).toHaveCount(0);

  await page.getByTestId("notes-write-own").click();
  await page.keyboard.type("words of my own");
  await expect.poll(async () => (await notesRows(id)).length).toBe(1);
  await expect(page.getByTestId("notes-save-state")).toHaveText(/saved/i, { timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId("notes-editor")).toContainText("words of my own", { timeout: 30_000 });
});

test("tabs keep their place, their caret and Clov's writing, and come back after a reload", async ({ page }) => {
  test.setTimeout(180_000);
  const id = await uploadSource(page);
  const tabs = page.getByTestId("workspace-tabs").getByRole("tab");
  const [original, notes] = [page.getByTestId(`workspace-tab-original:${id}`), page.getByTestId(`workspace-tab-notes:${id}`)];
  await page.getByTestId(`library-doc-${id}`).click();
  await page.getByTestId("library-document-notes").click();

  // ── Clov goes on writing behind another tab ───────────────────────────
  await expect(page.getByTestId("notes-writing")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Alt+1");
  await expect(original).toHaveAttribute("aria-selected", "true");
  await expect(notes.getByTestId("workspace-tab-writing")).toBeVisible();
  await expectAccessible(page, "workspace, a tab being written");
  await expect(notes.getByTestId("workspace-tab-writing")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("library-document-notes")).toHaveText(/Open Notes/);
  expect((await notesRows(id))[0].draft_part, "nothing was cut off").toBeNull();

  // ── The caret and the scroll are where they were left ─────────────────
  // Low enough that these short notes scroll.
  await page.setViewportSize({ width: 1280, height: 420 });
  await notes.click();
  const editor = page.getByTestId("notes-editor");
  await expect(editor.getByRole("heading", { name: LAST })).toHaveCount(1);
  await editor.getByRole("heading", { name: LAST }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" be");
  const scroller = page.locator("[data-edscroll]");
  const top = await scroller.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(100);
  await page.keyboard.press("Alt+1");
  await expect(original).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+2");
  await page.keyboard.type("fore");
  await expect(editor.getByRole("heading", { name: `${LAST} before` })).toHaveCount(1);
  expect(Math.abs((await scroller.evaluate(el => el.scrollTop)) - top)).toBeLessThan(4);
  await expect(page.getByTestId("notes-save-state")).toHaveText("Saved", { timeout: 15_000 });

  await page.setViewportSize({ width: 1280, height: 720 });

  // ── Dragged into another order, and the same after a reload ───────────
  const [from, to] = [(await notes.boundingBox())!, (await original.boundingBox())!];
  await page.mouse.move(from.x + 40, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 12, { steps: 6 });
  await page.mouse.move(to.x + 10, to.y + 12, { steps: 3 });
  await page.mouse.up();
  const order = () => tabs.evaluateAll(all => all.map(tab => (tab as HTMLElement).dataset.id));
  const moved = [`notes:${id}`, `original:${id}`];
  await expect.poll(order).toEqual(moved);
  await page.waitForTimeout(600); // the scroll is remembered a moment after it stops
  await page.reload();
  await expect.poll(order, { timeout: 30_000 }).toEqual(moved);
  await expect(editor.getByRole("heading", { name: `${LAST} before` })).toBeInViewport({ timeout: 30_000 });

  // ── Two Library tabs, each its own; a document takes the place of one ──
  await page.getByTestId("workspace-add").click();
  await page.keyboard.press("Alt+t");
  await expect.poll(order).toEqual([...moved, "library:1", "library:2"]);
  const inFront = (tab: string) => expect(page.getByTestId(`workspace-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
  await inFront("library:2");
  await page.goBack();
  await inFront("library:1");
  await page.goForward();
  await inFront("library:2");
  await expectAccessible(page, "workspace, two Library tabs");
  await page.getByTestId("workspace-pane-library:2").getByTestId("library-doc-rich-doc-bio-studyguide").click();
  await expect.poll(order).toEqual([...moved, "library:1", expect.stringMatching(/:rich-doc-bio-studyguide$/)]);

  // ── Dragged past the end, the last tab takes the plus with it ─────────
  const plus = page.getByTestId("workspace-add");
  const rested = (await plus.boundingBox())!.x;
  const end = (await tabs.last().boundingBox())!;
  await page.mouse.move(end.x + 40, end.y + 12);
  await page.mouse.down();
  await page.mouse.move(end.x + 140, end.y + 12, { steps: 5 });
  await expect.poll(async () => Math.round((await plus.boundingBox())!.x - rested)).toBe(100);
  await page.mouse.up();
  await expect.poll(async () => Math.round((await plus.boundingBox())!.x - rested)).toBe(0);

  // ── Closed, down to the one Library tab that is always left ───────────
  for (let left = 4; left > 0; left -= 1) {
    await expect(tabs).toHaveCount(left);
    await page.keyboard.press("Alt+w");
  }
  await expect.poll(order).toEqual([expect.stringMatching(/^library:/)]);
  await expect(page).toHaveURL(/\/library$/);
});

test("a tab dragged onto the page is a window with tabs of its own, and both can be worked in", async ({ page }) => {
  test.setTimeout(120_000);
  const id = "rich-doc-bio-studyguide";
  await queryRaw("DELETE FROM document_notes WHERE document_id = $1", [id]);
  await page.goto(`/library/${id}/notes`);
  await page.getByTestId("notes-write-own").click({ timeout: 30_000 });
  const pane = (tab: string) => page.getByTestId(`workspace-pane-${tab}`);
  const notes = pane(`notes:${id}`);
  /** Hold a tab over the page, at a share of its width and height. */
  const hold = async (tab: string, x: number, y: number, lands: Record<string, string>) => {
    const from = (await page.getByTestId(`workspace-tab-${tab}`).boundingBox())!;
    const all = (await page.getByTestId("app-shell").boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 12);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 80, { steps: 4 });
    await page.mouse.move(all.x + all.width * x, all.y + all.height * y, { steps: 4 });
    for (const [name, value] of Object.entries(lands)) {
      await expect(page.getByTestId("workspace-drop")).toHaveAttribute(name, value);
    }
  };

  const row = (testid: string) => page.getByTestId(testid).getByRole("tab")
    .evaluateAll(all => all.map(tab => (tab as HTMLElement).dataset.id));
  const [LEFT, RIGHT] = ["workspace-tabs", "workspace-tabs-2"];

  // ── Alone, it leaves a Library in the other window ────────────────────
  await hold(`notes:${id}`, 0.9, 0.5, { "data-edge": "right" });
  await page.mouse.up();
  const library = pane("library:1");
  await expect(library.getByTestId(`library-doc-${id}`)).toBeVisible({ timeout: 30_000 });
  await expect(notes).toBeVisible();
  const [left, right] = [(await library.boundingBox())!, (await notes.boundingBox())!];
  expect(Math.round(left.x + left.width)).toBe(Math.round(right.x));
  await expectAccessible(page, "workspace, a window with the Library and one with notes");

  // ── Typing goes to the window that was clicked, and is saved ──────────
  await notes.getByTestId("notes-editor").click();
  await expect(page).toHaveURL(new RegExp(`/library/${id}/notes$`));
  await page.keyboard.type("side by side");
  await expect.poll(async () => (await notesRows(id)).length).toBe(1);

  // ── One window copied into the notes brings its text, not the window ──
  const courses = library.getByRole("listbox", { name: "Course" });
  await library.getByTestId("library-course-switcher").click();
  await expect(courses).toBeVisible();
  await notes.getByTestId("notes-editor").click();
  await expect(courses, "a press in the other window closes it").toHaveCount(0);
  await library.getByTestId("library-course-switcher").click();
  await page.keyboard.press("Escape");
  await expect(courses).toHaveCount(0);
  await page.keyboard.press("Control+a");
  expect(await page.evaluate(() => [...document.querySelectorAll("[data-workspace-pane]:not([inert])")]
    .filter(el => getSelection()!.containsNode(el, true)).length)).toBe(1);
  await page.keyboard.press("Control+c");
  await notes.getByTestId("notes-editor").click();
  await page.keyboard.press("Control+v");
  await expect(notes.getByTestId("notes-editor").locator("button, main, [data-testid]")).toHaveCount(0);

  // ── Resized, no further than each window can stand ────────────────────
  const divider = page.getByTestId("workspace-divider");
  const at = (await divider.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(at.x - 900, 400, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await library.boundingBox())!.width)).toBe(420);
  await divider.dblclick();

  // ── Each window has its own plus and tabs ─────────────────────────────
  await page.getByTestId("workspace-add-2").click();
  await expect.poll(() => row(RIGHT)).toEqual([`notes:${id}`, "library:2"]);
  await library.getByTestId(/^library-doc-/).filter({ hasNot: page.getByTestId("library-notes-mark") }).first().click();
  await expect.poll(() => row(LEFT)).toEqual([expect.not.stringMatching(/^library:/)]);
  const [picked] = await row(LEFT);
  await expectAccessible(page, "workspace, two windows with tabs");

  // ── A tab goes to the other window, and all is there after a reload ───
  await page.getByTestId(`workspace-tab-notes:${id}`).click();
  await hold(`notes:${id}`, 0.25, 0.5, { "data-in": "page", "data-at": "0" });
  await page.mouse.up();
  await expect.poll(() => row(LEFT)).toEqual([picked, `notes:${id}`]);
  await expect.poll(() => row(RIGHT)).toEqual(["library:2"]);
  await page.waitForTimeout(600); // what is open is remembered a moment later
  await page.reload();
  await expect(notes.getByTestId("notes-editor")).toContainText("side by side", { timeout: 30_000 });
  expect([await row(LEFT), await row(RIGHT)]).toEqual([[picked, `notes:${id}`], ["library:2"]]);

  // ── Four, a quarter of the page each ──────────────────────────────────
  await hold(`notes:${id}`, 0.25, 0.95, { "data-edge": "bottom", "data-at": "0" });
  await page.mouse.up();
  await page.getByTestId("workspace-add-3").click();
  await expect.poll(() => row("workspace-tabs-3")).toEqual(["library:2", "library:1"]);
  await hold("library:1", 0.75, 0.95, { "data-edge": "bottom", "data-at": "2" });
  await page.mouse.up();
  await expect.poll(async () => Promise.all([LEFT, RIGHT, "workspace-tabs-3", "workspace-tabs-4"].map(row)))
    .toEqual([[picked], [`notes:${id}`], ["library:2"], ["library:1"]]);
  await expect(notes).toBeVisible();
  await expectAccessible(page, "workspace, four windows");

  // ── The last tab of a window takes the window with it ─────────────────
  await page.keyboard.press("Alt+KeyW");
  await expect(page.getByTestId("workspace-tabs-4")).toHaveCount(0);
  await expect(page.getByTestId("workspace-tabs-3")).toBeVisible();
});

test("the same notes in two windows never write over each other", async ({ page, context }) => {
  test.setTimeout(120_000);
  const id = "rich-doc-bio-studyguide";
  await queryRaw("DELETE FROM document_notes WHERE document_id = $1", [id]);
  await page.goto(`/library/${id}/notes`);
  await page.getByTestId("notes-write-own").click({ timeout: 30_000 });
  await page.keyboard.type("shared");
  await expect.poll(async () => (await notesRows(id)).length).toBe(1);
  await expect(page.getByTestId("notes-save-state")).toHaveText("Saved", { timeout: 15_000 });

  const editorOf = (p: typeof page) => p.getByTestId("notes-editor");
  const add = async (p: typeof page, text: string) => {
    await editorOf(p).locator("p").first().click();
    await p.keyboard.press("End");
    await p.keyboard.type(text);
  };
  const other = await context.newPage();
  await other.goto(`/library/${id}/notes`);
  await expect(editorOf(other)).toContainText("shared", { timeout: 30_000 });
  await add(other, " newer");
  await expect(other.getByTestId("notes-save-state")).toHaveText("Saved", { timeout: 15_000 });

  // ── The older window is refused, and keeps what was typed ─────────────
  await add(page, " mine");
  await expect(page.getByTestId("notes-conflict")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("workspace-tab-failed")).toBeVisible();
  await expect(editorOf(page)).toContainText("shared mine");
  await expectAccessible(page, "notes, changed in another window");
  await page.getByTestId("notes-conflict-mine").click();
  await expect(page.getByTestId("notes-conflict")).toHaveCount(0);
  await add(page, " still");
  await expect(page.getByTestId("notes-save-state")).toHaveText("Saved", { timeout: 15_000 });

  // ── Now the other one is older; it takes the newer notes ──────────────
  await add(other, " lost?");
  await other.getByTestId("notes-conflict-newer").click({ timeout: 15_000 });
  await expect(editorOf(other)).toContainText("shared mine still");
  await other.getByTestId("notes-actions").click();
  await other.getByTestId("notes-restore").click();
  await expect(editorOf(other), "the version not chosen was kept").toContainText("shared newer lost?");
});

test("one Clov over the original and its notes, out of the way while the student works", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = "rich-doc-bio-studyguide";
  await queryRaw("DELETE FROM document_notes WHERE document_id = $1", [id]);
  await page.goto(`/library/${id}/notes`);
  await page.getByTestId("notes-write-own").click({ timeout: 30_000 });
  await page.keyboard.type("my own words");
  await expect(page.getByTestId("notes-save-state")).toHaveText("Saved", { timeout: 15_000 });

  // ── The original in one half, the notes in the other ──────────────────
  await page.getByTestId("notes-original").click();
  await page.getByTestId(`workspace-tab-original:${id}`).click({ button: "right" });
  await page.getByTestId("workspace-menu-window-left").click();
  await expect(page.getByTestId("workspace-tabs-2")).toBeVisible();
  const editor = page.getByTestId("notes-editor");
  await expect(editor).toBeVisible();

  await expect(page.getByTestId("clov-button"), "one for the whole screen").toHaveCount(1);
  await page.keyboard.press("Alt+KeyC");
  await expect(page.getByTestId("clov-input")).toBeFocused();
  await expect(page.getByTestId("clov-reads").getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page, "Clov, before a question");

  // ── One question about both, and its answer into the notes ────────────
  const sent = page.waitForRequest("**/api/clov/ask");
  await page.keyboard.type("What is missing from my notes?");
  await page.keyboard.press("Enter");
  const { sources } = (await sent).postDataJSON() as { sources: { view: string; notes: string | null }[] };
  expect(sources.map(s => s.view).sort()).toEqual(["notes", "original"]);
  expect(sources.find(s => s.view === "notes")!.notes).toContain("my own words");
  await expect(page.getByTestId("clov-answer")).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, "Clov, with an answer");
  await page.getByRole("button", { name: "Add to Notes" }).click();
  await expect(editor.locator("blockquote")).toHaveCount(1);

  // ── The page can be used beside the bubbles, and typing clears them ───
  await editor.locator("p").first().click();
  await expect(page.getByTestId("clov-thread")).toBeVisible();
  await page.keyboard.type("more ");
  await expect(page.getByTestId("clov-thread")).toHaveCount(0);
  await expect(page.getByTestId("clov-peek")).toBeVisible();
  await expectAccessible(page, "Clov, out of the way");
  await expect(editor).toBeFocused();

  // ── The conversation goes with the student to another tab ─────────────
  await page.getByTestId("workspace-add").click();
  await page.keyboard.press("Alt+KeyC");
  await expect(page.getByTestId("clov-answer")).toBeVisible();
});
