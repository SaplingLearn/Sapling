/**
 * 02 — study / flashcards / notetaker / library
 * (docs/figma/inventory/02-quiz-study-notes-library.md).
 *
 * Every mutating call a recipe makes is either mocked (with its method) or
 * held, so the shared showcase DB never changes under the run. The note
 * agents, scans, uploads and imports are faked the same way.
 */
import { Buffer } from "node:buffer";

import { expect, type Locator, type Page, type Route } from "@playwright/test";

import { USER_ACTIVE as U } from "../../support/stack";
import { COURSE_CS101, NODE_RECURSION, visible } from "../helpers";
import type { RecipeBook } from "../types";

// ── Seed ids (backend/db/seed_local_rich.py) ─────────────────────────────────

const NOTE_CS = "rich-note-cs-week1";
const NOTE_MATH = "rich-note-math-vectors";
const DOC_MATH = "rich-doc-math-notes";

const LONG = 60_000;

// ── Routing primitives ───────────────────────────────────────────────────────

type PathMatch = string | RegExp;

/** Route one method + exact pathname (string) or pathname regex. */
async function on(
  page: Page,
  method: string | null,
  path: PathMatch,
  handler: (route: Route) => Promise<void> | void,
): Promise<void> {
  await page.route(
    (url) => (typeof path === "string" ? url.pathname === path : path.test(url.pathname)),
    async (route) => {
      if (method && route.request().method() !== method) return route.fallback();
      await handler(route);
    },
  );
}

function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function json(page: Page, method: string | null, path: PathMatch, body: unknown, status = 200) {
  await on(page, method, path, (route) => fulfillJson(route, body, status));
}

/** A failure whose `detail` is a human sentence, so `humanizeError` shows it. */
async function fail(page: Page, method: string | null, path: PathMatch, detail: string, status = 500) {
  await json(page, method, path, { detail }, status);
}

/** Never answer → the UI stays in its in-flight state. */
async function holdOn(page: Page, method: string | null, path: PathMatch) {
  await on(page, method, path, () => {
    /* intentionally never fulfilled */
  });
}

/** Pass the real response through `mutate`. */
async function patchJson(
  page: Page,
  method: string | null,
  path: PathMatch,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mutate: (body: any) => unknown,
) {
  await on(page, method, path, async (route) => {
    const res = await route.fetch();
    await fulfillJson(route, mutate(await res.json()), res.status());
  });
}

function sseBody(events: { event: string; data: unknown }[]): string {
  return events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join("");
}

async function sse(page: Page, method: string, path: PathMatch, events: { event: string; data: unknown }[]) {
  await on(page, method, path, (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(events) }),
  );
}

async function toast(page: Page, t: string | RegExp, timeout = 15_000) {
  await expect(page.getByRole("status").filter({ hasText: t }).first()).toBeVisible({ timeout });
}

// ── Graph reads ──────────────────────────────────────────────────────────────

const COURSES = `/api/graph/${U}/courses`;

// ── Study / flashcards ───────────────────────────────────────────────────────

const FLASHCARDS = /^\/api\/flashcards\/user\/[^/]+$/;

async function openCards(page: Page) {
  await page.goto("/study?mode=cards");
  await expect(page.getByText(/Card 1 of \d+/)).toBeVisible({ timeout: LONG });
}

async function openImport(page: Page): Promise<Locator> {
  await openCards(page);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Import flashcards", { timeout: 15_000 });
  return dialog;
}

const PASTE = [
  "Mitochondria\tSite of aerobic respiration; makes most of the cell's ATP",
  "Ribosome\tTranslates mRNA into a polypeptide chain",
  "Golgi apparatus\tModifies, sorts and packages proteins for secretion",
  "Lysosome\tMembrane-bound sac of digestive enzymes",
].join("\n");

async function pasteCards(dialog: Locator, text = PASTE) {
  await dialog.locator("textarea").fill(text);
}

function railRow(page: Page, code: string) {
  return page.locator("aside").getByRole("button", { name: new RegExp(`^${code}`) });
}

// ── Notetaker ────────────────────────────────────────────────────────────────

const NOTES_LIST = /^\/api\/notes\/user\/[^/]+$/;
const noteConcepts = (id = NOTE_CS) => `/api/notes/${id}/concepts`;

const LINKED = [
  { id: NODE_RECURSION, concept_name: "Recursion", mastery_tier: "struggling", mastery_score: 0.25, course_id: COURSE_CS101 },
  { id: "figma-linked-variables", concept_name: "Variables and Types", mastery_tier: "mastered", mastery_score: 0.86, course_id: COURSE_CS101 },
  { id: "figma-linked-control", concept_name: "Control Flow", mastery_tier: "learning", mastery_score: 0.52, course_id: COURSE_CS101 },
];

const NOTE_SUMMARY =
  "The note works through recursion as self-reference with a stopping condition, using `factorial` and a list sum as the worked examples. The open question at the end — why the base case has to return a value rather than just stop — is the thread worth picking up next.";
const NOTE_CHAT_REPLY =
  "Your note has the shape right. The bit still missing is what the base case hands back: it has to return a real value, because every call above it is waiting to add something to that result.";

async function openNote(page: Page, id = NOTE_CS) {
  await page.goto(`/notetaker?note=${id}`);
  await expect(page.getByRole("textbox", { name: "Untitled note" })).toBeVisible({ timeout: LONG });
}

const noteBody = (page: Page) => page.getByPlaceholder("Start writing — Sapling will pick up concepts as you go.");

async function openFullscreenChat(page: Page) {
  await openNote(page);
  await page.getByTitle("Fullscreen editor").click();
  await expect(page.getByText("Quick questions")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600); // pane fade-in
}

async function sendNoteChat(page: Page) {
  const input = page.getByPlaceholder("Ask a quick question…");
  await input.fill("Why does the base case have to return a value?");
  await input.press("Enter");
}

// ── Library / upload ─────────────────────────────────────────────────────────

const DOCS = `/api/documents/user/${U}`;
const UPLOAD = "/api/documents/upload";

async function openLibrary(page: Page) {
  await page.goto("/library");
  await visible(page, `library-doc-${DOC_MATH}`, LONG);
}

async function openDetail(page: Page) {
  await openLibrary(page);
  await page.getByTestId(`library-doc-${DOC_MATH}`).click();
  await visible(page, "library-detail-delete");
}

const PDF = {
  name: "lecture-05-recursion.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.alloc(1_258_291, 32),
};

async function openUpload(page: Page) {
  await openLibrary(page);
  await page.getByTestId("library-upload").click();
  await visible(page, "upload-modal");
}

async function queueFile(page: Page) {
  await openUpload(page);
  await page.getByTestId("upload-modal-file-input").setInputFiles(PDF);
  await visible(page, "upload-modal-file-row-0");
}

function uploadEvent(type: string, step: string, message: string, data: unknown = null) {
  return { event: type, data: { type, step, message, data } };
}

function uploadDone(category = "lecture_notes") {
  return [
    uploadEvent("status", "received", "Received lecture-05-recursion.pdf"),
    uploadEvent("progress", "extracting", "Extracting text…"),
    uploadEvent("progress", "extracted", "Extracted 18,412 characters"),
    uploadEvent("progress", "classifying", "Classifying…"),
    uploadEvent("progress", "classified", `Classified as ${category.replace("_", " ")}`),
    uploadEvent("progress", "summarizing", "Extracting summary…"),
    uploadEvent("progress", "concepts", "3 concepts"),
    uploadEvent("progress", "merging", "Merging into your graph…"),
    uploadEvent("progress", "merged", "Merged"),
    uploadEvent("result", "complete", "Processing complete", {
      id: "figma-upload-doc",
      classification: { category, is_syllabus: category === "syllabus", confidence: 0.96 },
      summary: {
        headline: "Recursion, the call stack, and when to reach for it",
        abstract:
          "Lecture notes covering recursive problem decomposition: how a function expressed in terms of itself terminates, what each pending call costs on the stack, and the tree and divide-and-conquer shapes where recursion reads more clearly than iteration.",
      },
      concepts: {
        concepts: [
          { name: "Recursion", description: "A function defined in terms of a smaller call to itself.", importance: 0.9 },
          { name: "Base Case", description: "The condition that returns without recursing.", importance: 0.8 },
          { name: "Call Stack", description: "The frames holding each pending call.", importance: 0.7 },
        ],
      },
    }),
    uploadEvent("status", "done", "Done", { document_id: "figma-upload-doc" }),
  ];
}

async function uploadToDone(page: Page, category = "lecture_notes") {
  await sse(page, "POST", UPLOAD, uploadDone(category));
  await queueFile(page);
  await page.getByTestId("upload-modal-submit").click();
  await visible(page, "upload-modal-done", 30_000);
}

// ─────────────────────────────────────────────────────────────────────────────

export const RECIPES_STUDY: RecipeBook = {
  // ════════════════════════════ /flashcards ═════════════════════════════════

  "cards/loading": {
    run: async (page) => {
      await holdOn(page, "GET", FLASHCARDS);
      await page.goto("/study?mode=cards");
      await expect(page.getByRole("button", { name: /Generate cards/ })).toBeVisible({ timeout: LONG });
      await expect(page.locator(".skeleton").first()).toBeVisible();
    },
  },

  "cards/empty-all": {
    run: async (page) => {
      await json(page, "GET", FLASHCARDS, { flashcards: [] });
      await page.goto("/study?mode=cards");
      await expect(page.getByText("Pick a course and generate cards from your library material.")).toBeVisible({ timeout: LONG });
    },
  },

  "cards/empty-course": {
    run: async (page) => {
      await openCards(page);
      await railRow(page, "CS101").first().click();
      await expect(page.getByText("Generate cards for this course to start reviewing.")).toBeVisible();
    },
  },

  "cards/front": {
    run: async (page) => {
      await openCards(page);
      await expect(page.getByText("Click or press Space to reveal")).toBeVisible();
      await expect(page.getByRole("button", { name: /easy/ })).toBeDisabled();
    },
  },

  "cards/back-flipped": {
    run: async (page) => {
      await openCards(page);
      await page.keyboard.press("Space");
      await expect(page.getByRole("button", { name: /easy/ })).toBeEnabled();
      await page.waitForTimeout(700); // 3D flip
    },
  },

  "cards/rated-next": {
    run: async (page) => {
      await json(page, "POST", "/api/flashcards/rate", { ok: true });
      await openCards(page);
      await page.keyboard.press("Space");
      await page.getByRole("button", { name: /easy/ }).click();
      await expect(page.getByText(/Card 2 of \d+/)).toBeVisible();
    },
  },

  "cards/topic-filtered": {
    run: async (page) => {
      await openCards(page);
      await page.getByRole("button", { name: "Linear Algebra", exact: true }).click();
      await expect(page.getByText("Card 1 of 3")).toBeVisible();
    },
  },

  "cards/course-filtered": {
    run: async (page) => {
      await openCards(page);
      await railRow(page, "MATH210").first().click();
      await expect(page.getByText("Card 1 of 3")).toBeVisible();
    },
  },

  "cards/generating": {
    run: async (page) => {
      await holdOn(page, "POST", "/api/flashcards/generate");
      await openCards(page);
      await railRow(page, "MATH210").first().click();
      await page.getByRole("button", { name: /Generate cards/ }).click();
      await expect(page.getByRole("button", { name: /Generating…/ })).toBeVisible();
    },
  },

  "cards/generate-warn": {
    run: async (page) => {
      await openCards(page);
      await page.getByRole("button", { name: /Generate cards/ }).click();
      await toast(page, "Pick a course or topic before generating.");
    },
  },

  "cards/generate-error": {
    run: async (page) => {
      await fail(page, "POST", "/api/flashcards/generate", "Couldn't generate cards right now.");
      await openCards(page);
      await railRow(page, "MATH210").first().click();
      await page.getByRole("button", { name: /Generate cards/ }).click();
      await toast(page, "Couldn't generate cards right now.");
    },
  },

  "cards/deleted": {
    run: async (page) => {
      await json(page, "DELETE", /^\/api\/flashcards\/[^/]+$/, { deleted: true });
      await openCards(page);
      await page.getByRole("button", { name: /Delete card/ }).click();
      await toast(page, "Card deleted");
    },
  },

  // ── Import modal ──

  "import/paste-empty": {
    run: async (page) => {
      const dialog = await openImport(page);
      await expect(dialog).toContainText("No cards parsed yet.");
    },
  },

  "import/paste-parsed": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByPlaceholder("e.g. Cell Biology — Chapter 5").fill("Cell Biology — Organelles");
      await pasteCards(dialog);
      await expect(dialog).toContainText("4 valid · 0 flagged");
    },
  },

  "import/paste-table-flagged-row": {
    run: async (page) => {
      const dialog = await openImport(page);
      // Auto-detect (lib/flashcardParsers.detectDelimiters) scores newline rows
      // at 4/5 = 0.8 here, but PASTE's Mitochondria definition carries a ";",
      // and a ";"-split yields 2 tab-bearing chunks = 1.0, so it would pick
      // Semicolon and parse 2 cards. Drop that ";" so newline/tab wins.
      const rows = PASTE.replace("respiration; makes", "respiration, makes");
      await pasteCards(dialog, `${rows}\nEndoplasmic reticulum`);
      await expect(dialog).toContainText("4 valid · 1 flagged");
    },
  },

  "import/custom-separator": {
    run: async (page) => {
      const dialog = await openImport(page);
      await pasteCards(
        dialog,
        [
          "Mitochondria :: Site of aerobic respiration",
          "Ribosome :: Translates mRNA into protein",
          "Lysosome :: Sac of digestive enzymes",
        ].join("\n"),
      );
      // Listbox triggers in the dialog: course, term separator, card separator.
      await dialog.locator('button[aria-haspopup="listbox"]').nth(1).click();
      await page.getByRole("option", { name: "Custom…" }).click();
      await dialog.getByPlaceholder("Custom separator").fill("::");
      await expect(dialog).toContainText("3 valid · 0 flagged");
    },
  },

  "import/reverse-on": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByPlaceholder("e.g. Cell Biology — Chapter 5").fill("Cell Biology — Organelles");
      await pasteCards(dialog);
      await dialog.getByLabel("Generate reverse cards").check();
      await expect(dialog.getByRole("button", { name: "Import 8 cards" })).toBeVisible();
    },
  },

  "import/cleaning": {
    run: async (page) => {
      await holdOn(page, "POST", "/api/flashcards/import/cleanup");
      const dialog = await openImport(page);
      await pasteCards(dialog);
      await dialog.getByRole("button", { name: /Clean up with AI/ }).click();
      await expect(dialog.getByRole("button", { name: /Cleaning…/ })).toBeVisible();
    },
  },

  "import/cloze": {
    run: async (page) => {
      await json(page, "POST", "/api/flashcards/import/cloze", {
        cards: [
          { front: "The ____ is the site of aerobic respiration.", back: "mitochondrion" },
          { front: "Ribosomes translate ____ into a polypeptide chain.", back: "mRNA" },
          { front: "The Golgi apparatus modifies, sorts and ____ proteins.", back: "packages" },
        ],
      });
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "Cloze deletion (AI)" }).click();
      await dialog
        .locator("textarea")
        .fill(
          "The mitochondrion is the site of aerobic respiration. Ribosomes translate mRNA into a polypeptide chain, and the Golgi apparatus modifies, sorts and packages proteins.",
        );
      await dialog.getByRole("button", { name: "Generate cloze cards" }).click();
      await expect(dialog).toContainText("3 valid · 0 flagged");
    },
  },

  "import/upload-tab": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "Upload", exact: true }).click();
      await expect(dialog).toContainText("Drop or click to upload .csv");
    },
  },

  "import/upload-errors": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "Upload", exact: true }).click();
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "biology-deck.doc",
        mimeType: "application/msword",
        buffer: Buffer.from("not a deck"),
      });
      await toast(page, "Unsupported file type: .doc");
    },
  },

  "import/url-tab": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "URL", exact: true }).click();
      await expect(dialog.getByPlaceholder("https://quizlet.com/12345/some-set")).toBeVisible();
    },
  },

  "import/url-blocked": {
    run: async (page) => {
      await fail(page, "POST", "/api/flashcards/import/parse", "Quizlet blocked the request", 422);
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "URL", exact: true }).click();
      await dialog.getByPlaceholder("https://quizlet.com/12345/some-set").fill("https://quizlet.com/512839/cell-organelles");
      await dialog.getByRole("button", { name: "Fetch cards" }).click();
      await expect(dialog).toContainText("Couldn't fetch this URL");
    },
  },

  "import/url-error": {
    run: async (page) => {
      await fail(page, "POST", "/api/flashcards/import/parse", "Upstream timed out", 502);
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "URL", exact: true }).click();
      await dialog.getByPlaceholder("https://quizlet.com/12345/some-set").fill("https://quizlet.com/512839/cell-organelles");
      await dialog.getByRole("button", { name: "Fetch cards" }).click();
      await toast(page, /Fetch failed/);
    },
  },

  "import/ai-tab-paste": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "AI", exact: true }).click();
      await expect(dialog.getByPlaceholder("Paste lecture notes, a study guide, or a course topic.")).toBeVisible();
    },
  },

  "import/ai-tab-library": {
    run: async (page) => {
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "AI", exact: true }).click();
      await dialog.getByRole("button", { name: "From library" }).click();
      await expect(dialog.getByText(/Pick a document…|No library documents yet/)).toBeVisible();
    },
  },

  "import/ai-tab-generating": {
    run: async (page) => {
      await holdOn(page, "POST", "/api/flashcards/import/generate");
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "AI", exact: true }).click();
      await dialog
        .getByPlaceholder("Paste lecture notes, a study guide, or a course topic.")
        .fill("Cell organelles: mitochondria, ribosomes, the Golgi apparatus and lysosomes, and what each one does.");
      await dialog.getByRole("button", { name: "Generate cards" }).click();
      await expect(dialog.getByRole("button", { name: "Generating…" })).toBeVisible();
    },
  },

  "import/photo-tab": {
    run: async (page) => {
      await holdOn(page, "POST", "/api/flashcards/import/parse");
      const dialog = await openImport(page);
      await dialog.getByRole("button", { name: "Photo", exact: true }).click();
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "whiteboard.png",
        mimeType: "image/png",
        buffer: Buffer.from("89504e470d0a1a0a", "hex"),
      });
      await expect(dialog).toContainText("Reading image…");
    },
  },

  "import/committing": {
    run: async (page) => {
      await holdOn(page, "POST", "/api/flashcards/import/commit");
      const dialog = await openImport(page);
      await dialog.getByPlaceholder("e.g. Cell Biology — Chapter 5").fill("Cell Biology — Organelles");
      await pasteCards(dialog);
      await dialog.getByRole("button", { name: "Import 4 cards" }).click();
      await expect(dialog.getByRole("button", { name: "Importing…" })).toBeVisible();
    },
  },

  "import/commit-error": {
    run: async (page) => {
      await fail(page, "POST", "/api/flashcards/import/commit", "Couldn't save these cards.");
      const dialog = await openImport(page);
      await dialog.getByPlaceholder("e.g. Cell Biology — Chapter 5").fill("Cell Biology — Organelles");
      await pasteCards(dialog);
      await dialog.getByRole("button", { name: "Import 4 cards" }).click();
      await toast(page, /Import failed/);
    },
  },

  // ════════════════════════════ /notetaker ══════════════════════════════════

  "notes/loading": {
    run: async (page) => {
      await holdOn(page, "GET", NOTES_LIST);
      await page.goto("/notetaker");
      await expect(page.getByTestId("notetaker-skeleton")).toBeVisible({ timeout: LONG });
    },
  },

  "notes/empty": {
    run: async (page) => {
      await json(page, "GET", NOTES_LIST, { notes: [] });
      await page.goto("/notetaker");
      await expect(page.getByRole("button", { name: /Create your first note/ })).toBeEnabled({ timeout: LONG });
    },
  },

  "notes/empty-no-courses": {
    run: async (page) => {
      await json(page, "GET", NOTES_LIST, { notes: [] });
      await json(page, "GET", COURSES, { courses: [] });
      await page.goto("/notetaker");
      await expect(page.getByText("Add a course first to start taking notes.")).toBeVisible({ timeout: LONG });
    },
  },

  "notes/course-picker": {
    run: async (page) => {
      await openNote(page);
      await page.getByRole("button", { name: /New note/ }).click();
      await expect(page.getByText("Which course is this for?")).toBeVisible();
    },
  },

  "notes/three-pane": {
    run: async (page) => {
      await openNote(page);
      await expect(page.getByRole("textbox", { name: "Untitled note" })).toHaveValue("Week 1 — Variables");
      await expect(page.getByText("Linked concepts")).toBeVisible();
    },
  },

  "notes/list-filtered": {
    run: async (page) => {
      await openNote(page);
      await page.getByRole("button", { name: "CS101", exact: true }).first().click();
      await expect(page.getByText(/^\d+ \/ \d+$/)).toBeVisible();
    },
  },

  "notes/list-no-match": {
    run: async (page) => {
      await openNote(page);
      await page.getByPlaceholder("Search notes…").fill("thermodynamics");
      await expect(page.getByText("No notes match the current filters.")).toBeVisible();
    },
  },

  "notes/saving": {
    run: async (page) => {
      await holdOn(page, "PATCH", /^\/api\/notes\/[^/]+$/);
      await openNote(page);
      await noteBody(page).press("End");
      await noteBody(page).pressSequentially(" Strings are immutable.");
      await expect(page.getByText("Saving…")).toBeVisible({ timeout: 10_000 });
    },
  },

  "notes/saved": {
    run: async (page) => {
      await json(page, "PATCH", /^\/api\/notes\/[^/]+$/, { id: NOTE_CS });
      await openNote(page);
      await noteBody(page).press("End");
      await noteBody(page).pressSequentially(" Strings are immutable.");
      await expect(page.getByText("Saved · just now")).toBeVisible({ timeout: 10_000 });
    },
  },

  "notes/no-concepts": {
    run: async (page) => {
      await json(page, "GET", noteConcepts(), { concepts: [] });
      await openNote(page);
      await expect(page.getByText("No concepts linked yet.", { exact: false })).toBeVisible();
      await expect(page.getByRole("button", { name: "Generate quiz" })).toBeDisabled();
    },
  },

  "notes/concepts-linked": {
    run: async (page) => {
      await json(page, "GET", noteConcepts(), { concepts: LINKED });
      await openNote(page);
      await expect(page.getByRole("button", { name: "Unlink Recursion" })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: "Generate quiz" })).toBeEnabled();
    },
  },

  "notes/concept-picker": {
    run: async (page) => {
      await openNote(page);
      await page.getByRole("button", { name: /Link concept/ }).click();
      await expect(page.getByPlaceholder("Search concepts…")).toBeVisible();
      await expect(page.getByText("Loading…")).toHaveCount(0, { timeout: 30_000 });
    },
  },

  "notes/tags-empty": {
    run: async (page) => {
      await patchJson(page, "GET", NOTES_LIST, (body) => ({
        ...body,
        notes: (body.notes ?? []).map((n: { id: string }) => (n.id === NOTE_CS ? { ...n, tags: [] } : n)),
      }));
      await openNote(page);
      await expect(page.getByText("No tags.")).toBeVisible();
    },
  },

  "notes/tag-adding": {
    run: async (page) => {
      await openNote(page);
      await page.getByRole("button", { name: "+ Add" }).click();
      await page.getByPlaceholder("tag").fill("midterm");
      await expect(page.getByPlaceholder("tag")).toHaveValue("midterm");
    },
  },

  "notes/busy-summarize": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/notes/${NOTE_CS}/summarize`);
      await openNote(page);
      await page.getByRole("button", { name: "Summarize note" }).click();
      await expect(page.getByRole("button", { name: "Summarizing…" })).toBeVisible();
    },
  },

  "notes/busy-extract": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/notes/${NOTE_CS}/extract-concepts`);
      await openNote(page);
      await page.getByRole("button", { name: "Extract concepts" }).click();
      await expect(page.getByRole("button", { name: "Extracting…" })).toBeVisible();
    },
  },

  "notes/busy-quiz": {
    run: async (page) => {
      await json(page, "GET", noteConcepts(), { concepts: LINKED });
      await holdOn(page, "POST", `/api/notes/${NOTE_CS}/generate-quiz`);
      await openNote(page);
      const btn = page.getByRole("button", { name: "Generate quiz" });
      await expect(btn).toBeEnabled({ timeout: 15_000 });
      await btn.click();
      await expect(page.getByRole("button", { name: "Building quiz…" })).toBeVisible();
    },
  },

  "notes/busy-tutor": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/notes/${NOTE_CS}/send-to-tutor`);
      await openNote(page);
      await page.getByRole("button", { name: "Send to tutor" }).click();
      await expect(page.getByRole("button", { name: "Opening tutor…" })).toBeVisible();
    },
  },

  "notes/busy-delete": {
    run: async (page) => {
      await holdOn(page, "DELETE", `/api/notes/${NOTE_CS}`);
      await openNote(page);
      await page.getByRole("button", { name: /Delete note/ }).click();
      await expect(page.getByRole("button", { name: /Deleting…/ })).toBeVisible();
    },
  },

  "notes/summary-shown": {
    run: async (page) => {
      await json(page, "POST", `/api/notes/${NOTE_CS}/summarize`, { summary: NOTE_SUMMARY });
      await openNote(page);
      await page.getByRole("button", { name: "Summarize note" }).click();
      await expect(page.getByText("Last summary")).toBeVisible({ timeout: 15_000 });
    },
  },

  "notes/action-error-toast": {
    run: async (page) => {
      await fail(page, "POST", `/api/notes/${NOTE_CS}/summarize`, "Couldn't summarize this note.");
      await openNote(page);
      await page.getByRole("button", { name: "Summarize note" }).click();
      await toast(page, "Couldn't summarize this note.");
    },
  },

  "notes/fullscreen": {
    run: async (page) => {
      await openFullscreenChat(page);
      await expect(page.getByText("Esc to exit")).toBeVisible();
    },
  },

  "notes/chat-empty": {
    run: async (page) => {
      await openFullscreenChat(page);
      await expect(page.getByPlaceholder("Ask a quick question…")).toBeVisible();
    },
  },

  "notes/chat-thinking": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/notes/${NOTE_CS}/chat`);
      await openFullscreenChat(page);
      await sendNoteChat(page);
      await expect(page.getByText("Sapling is thinking…")).toBeVisible();
    },
  },

  "notes/chat-replied": {
    run: async (page) => {
      await json(page, "POST", `/api/notes/${NOTE_CS}/chat`, { reply: NOTE_CHAT_REPLY });
      await openFullscreenChat(page);
      await sendNoteChat(page);
      await expect(page.getByText(NOTE_CHAT_REPLY.slice(0, 40))).toBeVisible({ timeout: 15_000 });
    },
  },

  "notes/chat-error": {
    run: async (page) => {
      await fail(page, "POST", `/api/notes/${NOTE_CS}/chat`, "Chat is unavailable.");
      await openFullscreenChat(page);
      await sendNoteChat(page);
      await expect(page.getByText("Sorry — something went wrong. Try again?")).toBeVisible({ timeout: 15_000 });
    },
  },

  "notes/deep-link-note": {
    run: async (page) => {
      await openNote(page, NOTE_MATH);
      await expect(page.getByRole("textbox", { name: "Untitled note" })).toHaveValue("Vectors Overview");
    },
  },

  // ════════════════════════════ /library ════════════════════════════════════

  "lib/loading": {
    run: async (page) => {
      await holdOn(page, "GET", DOCS);
      await page.goto("/library");
      await visible(page, "library-search", LONG);
      await expect(page.locator(".skeleton").first()).toBeVisible();
    },
  },

  "lib/empty": {
    run: async (page) => {
      await json(page, "GET", DOCS, { documents: [] });
      await page.goto("/library");
      await expect(page.getByText("Your library is quiet")).toBeVisible({ timeout: LONG });
    },
  },

  "lib/upload-disabled": {
    run: async (page) => {
      await json(page, "GET", COURSES, { courses: [] });
      await page.goto("/library");
      await expect(page.getByTestId("library-upload")).toBeDisabled({ timeout: LONG });
    },
  },

  "lib/grid": {
    run: async (page) => {
      await openLibrary(page);
      await expect(page.getByRole("button", { name: "Grid", exact: true })).toHaveAttribute("aria-pressed", "true");
    },
  },

  "lib/list": {
    run: async (page) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "List", exact: true }).click();
      await expect(page.getByRole("button", { name: "List", exact: true })).toHaveAttribute("aria-pressed", "true");
      await visible(page, `library-doc-${DOC_MATH}`);
    },
  },

  "lib/category-filtered": {
    run: async (page) => {
      await openLibrary(page);
      await page.getByRole("button", { name: "lecture notes", exact: true }).click();
      await expect(page.getByRole("button", { name: "lecture notes", exact: true })).toHaveAttribute("aria-pressed", "true");
      await visible(page, `library-doc-${DOC_MATH}`);
    },
  },

  "lib/course-rail": {
    run: async (page) => {
      await openLibrary(page);
      await visible(page, "library-course-filter-all");
      await visible(page, `library-course-filter-${COURSE_CS101}`);
    },
  },

  "lib/course-scan": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/documents/course/${COURSE_CS101}/scan-concepts`);
      await openLibrary(page);
      await page.getByTestId(`library-course-filter-${COURSE_CS101}`).click();
      await page.getByTestId("library-course-scan").click();
      await expect(page.getByTestId("library-course-scan")).toHaveText(/Scanning…/);
    },
  },

  "lib/detail-modal": {
    run: async (page) => {
      await openDetail(page);
      await visible(page, "library-detail-scan");
    },
  },

  "lib/detail-concept-open": {
    run: async (page) => {
      await openDetail(page);
      await page.getByTestId("library-concept-toggle-0").click();
      await expect(page.getByText("Objects with magnitude and direction in a vector space.")).toBeVisible();
    },
  },

  "lib/detail-scanning": {
    run: async (page) => {
      await holdOn(page, "POST", `/api/documents/doc/${DOC_MATH}/scan-concepts`);
      await openDetail(page);
      await page.getByTestId("library-detail-scan").click();
      await expect(page.getByTestId("library-detail-scan")).toHaveText(/Scanning…/);
    },
  },

  "lib/detail-scanned": {
    run: async (page) => {
      await json(page, "POST", `/api/documents/doc/${DOC_MATH}/scan-concepts`, {
        concepts: ["Vectors", "Matrices", "Linear Transformations", "Eigenvalues"],
        added: 2,
        existing: 2,
      });
      await openDetail(page);
      await page.getByTestId("library-detail-scan").click();
      await expect(page.getByText("Added 2 new concepts on top of the existing 2.")).toBeVisible({ timeout: 15_000 });
    },
  },

  "lib/detail-delete-armed": {
    run: async (page) => {
      await openDetail(page);
      await page.getByTestId("library-detail-delete").click();
      await expect(page.getByTestId("library-detail-delete")).toContainText("Click again to confirm");
    },
  },

  "lib/deleted": {
    run: async (page) => {
      await json(page, "DELETE", `/api/documents/doc/${DOC_MATH}`, { deleted: true });
      await openDetail(page);
      await page.getByTestId("library-detail-delete").click();
      await page.getByTestId("library-detail-delete").click();
      await toast(page, "Document deleted");
    },
  },

  "lib/syllabus-toast": {
    run: async (page) => {
      await uploadToDone(page, "syllabus");
      await page.getByTestId("upload-modal-done").click();
      await toast(page, "Syllabus processed — new assignments will appear on the calendar.");
    },
  },

  // ── Upload modal ──

  "upload/empty": {
    run: async (page) => {
      await openUpload(page);
      await expect(page.getByTestId("upload-modal")).toContainText("0 files queued");
      await expect(page.getByTestId("upload-modal-submit")).toBeDisabled();
    },
  },

  "upload/dragging": {
    run: async (page) => {
      await openUpload(page);
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      await page.getByTestId("upload-modal-dropzone").dispatchEvent("dragenter", { dataTransfer });
      await page.getByTestId("upload-modal-dropzone").dispatchEvent("dragover", { dataTransfer });
      await expect(page.getByTestId("upload-modal-dropzone")).toContainText("Drop to add files");
    },
  },

  "upload/rejected-toast": {
    run: async (page) => {
      await openUpload(page);
      await page.getByTestId("upload-modal-file-input").setInputFiles({
        name: "lecture-notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("plain text"),
      });
      await toast(page, "lecture-notes.txt: only PDF / DOCX / PPTX / XLSX are accepted.");
    },
  },

  "upload/course-search-results": {
    run: async (page) => {
      await json(page, "GET", "/api/onboarding/courses", {
        courses: [
          { id: "figma-cat-cs201", course_code: "CS201", course_name: "Data Structures" },
          { id: "figma-cat-cs210", course_code: "CS210", course_name: "Computer Systems" },
          { id: "figma-cat-cs230", course_code: "CS230", course_name: "Discrete Mathematics" },
        ],
      });
      await openUpload(page);
      await page.getByTestId("upload-modal-course-search").fill("CS2");
      await visible(page, "upload-modal-course-result-figma-cat-cs201", 15_000);
    },
  },

  "upload/course-added": {
    run: async (page) => {
      await json(page, "GET", "/api/onboarding/courses", {
        courses: [{ id: "figma-cat-cs201", course_code: "CS201", course_name: "Data Structures" }],
      });
      await json(page, "POST", COURSES, { course_id: "figma-cat-cs201", already_existed: false });
      await openUpload(page);
      await page.getByTestId("upload-modal-course-search").fill("CS201");
      await page.getByTestId("upload-modal-course-result-figma-cat-cs201").click();
      await toast(page, "Added CS201");
    },
  },

  "upload/queued": {
    run: async (page) => {
      await queueFile(page);
      await expect(page.getByTestId("upload-modal-file-row-0")).toContainText("queued");
      await expect(page.getByTestId("upload-modal-submit")).toBeEnabled();
    },
  },

  "upload/processing-sse": {
    run: async (page) => {
      await holdOn(page, "POST", UPLOAD);
      await queueFile(page);
      await page.getByTestId("upload-modal-submit").click();
      await expect(page.getByTestId("upload-modal-file-row-0")).toContainText("processing…");
      await expect(page.getByTestId("upload-modal-file-row-0")).toContainText("Starting upload…");
    },
  },

  "upload/done": {
    run: async (page) => {
      await uploadToDone(page);
      await expect(page.getByTestId("upload-modal-file-row-0")).toContainText("Base Case");
      await visible(page, "upload-modal-file-reanalyze-0");
    },
  },

  "upload/category-changed": {
    run: async (page) => {
      await json(page, "PATCH", "/api/documents/doc/figma-upload-doc", { id: "figma-upload-doc", category: "slides" });
      await uploadToDone(page);
      await page.getByTestId("upload-modal-file-row-0").getByRole("button", { name: "Category", exact: true }).click();
      await page.getByRole("option", { name: "Slides" }).click();
      await toast(page, "Category updated");
    },
  },

  "upload/error": {
    run: async (page) => {
      await sse(page, "POST", UPLOAD, [
        uploadEvent("status", "received", "Received lecture-05-recursion.pdf"),
        uploadEvent("progress", "extracting", "Extracting text…"),
        uploadEvent("error", "failed", "Couldn't read any text from this PDF — it may be a scan.", {
          request_id: "5c1e9a7b-2f04-4d8e-9b13-6a0f2d7c4e11",
        }),
      ]);
      await queueFile(page);
      await page.getByTestId("upload-modal-submit").click();
      await visible(page, "upload-modal-file-retry-0", 30_000);
      await expect(page.getByTestId("upload-modal-file-row-0")).toContainText("Reference:");
    },
  },
};
