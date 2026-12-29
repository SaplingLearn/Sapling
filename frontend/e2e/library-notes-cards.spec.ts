/**
 * Journey: a deck of flashcards is written, generated into, studied and saved.
 *
 * `src/lib/notes/decks.test.ts` covers the rules. This is what jsdom cannot
 * show: the browser typing in a side without running into the next one, a click
 * turning a card over, Ctrl+Z after a card is taken out, the Study generator
 * answering for a note, and what a finished note offers at the top.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import { expectAccessible } from "./support/a11y";
import { expect, test } from "./support/fixtures";

test("flashcards are written, generated, studied and saved", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  await editor.locator(":scope > p").last().click();
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" }).getByRole("button", { name: /^Flashcard/ }).click();

  const deck = editor.locator('[data-blk="card"]');
  const face = (n: number) => deck.locator(".fc-face").nth(n);
  const side = (name: string) => deck.getByRole("textbox", { name, exact: true });
  const button = (name: string) => deck.getByRole("button", { name, exact: true });
  const up = deck.locator(".fc-card[data-on] .fc-face:not([aria-hidden])");
  const keys = page.keyboard;

  // It opens to be written, and Tab goes on, to a new card at the end.
  await expect(side("Front of card 1")).toBeFocused();
  await keys.type("cat");
  await keys.press("Tab");
  await keys.type("gato");
  await keys.press("Home");
  await keys.press("Backspace"); // stays in its own side
  await keys.press("Tab");
  await keys.type("dog");
  await keys.press("Tab");
  await keys.type("perro");
  await keys.press("Enter");
  await keys.type("(m.)");
  await expect(face(0)).toHaveText("cat");
  await expect(face(1)).toHaveText("gato");
  await expect(side("Back of card 2").locator("br")).not.toHaveCount(0);
  await expectAccessible(page, "a deck being written");

  // The list opens a card, and takes one out.
  await expect(button("2 dog")).toHaveAttribute("aria-current", "true");
  await button("1 cat").click();
  await expect(side("Front of card 1")).toBeFocused();
  await button("Remove card 1").click();
  await expect(deck.locator(".fc-card")).toHaveCount(1);
  await keys.press("Control+z");
  await expect(deck.locator(".fc-card")).toHaveCount(2);

  // Study's generator, over the note's own words.
  await button("Generate from notes").click();
  await expect(deck.locator(".fc-card")).toHaveCount(5, { timeout: 30_000 });
  await expect(page.getByTestId("notes-toast")).toHaveText("Added 3 cards");
  // A long deck scrolls in its list, and the block stays as tall as it was.
  const tall = (await deck.boundingBox())!.height;
  for (const word of ["one", "two", "three", "four", "five"]) {
    await button("Add card").click();
    await keys.type(word);
  }
  const list = deck.locator(".fc-list");
  expect(await list.evaluate(e => e.scrollHeight > e.clientHeight && e.scrollTop > 0)).toBe(true);
  await expect(button("10 five")).toBeInViewport();
  expect(Math.abs((await deck.boundingBox())!.height - tall)).toBeLessThan(2);
  await expectAccessible(page, "a long deck being written");
  await button("1 cat").click();

  await button("Done").click();
  await expect(button("Edit")).toBeFocused();
  await expect(deck.locator(".fc-at")).toHaveText("Card 1 of 10");
  await up.click();
  await expect(up).toHaveText("gato");
  await button("Next card").click();
  await expect(up).toHaveText("dog");
  await button("Flip Card").click();
  await expect(up).toContainText("perro");
  await expectAccessible(page, "a deck being studied");

  // Edit opens the side that was up.
  await button("Edit").click();
  await expect(side("Back of card 2")).toBeFocused();
  const saved = page.waitForResponse(r =>
    r.request().method() === "PUT" && r.url().includes("/notes") && (r.request().postData() ?? "").includes("un perro"));
  await keys.press("Control+a");
  await keys.type("un perro");
  expect((await saved).ok()).toBe(true);
  await expect(face(2)).toHaveText("dog");
  await page.reload();
  await expect(deck.locator(".fc-at")).toHaveText("Card 1 of 10", { timeout: 30_000 });
  await expect(up).toHaveText("cat");

  // A finished note is studied, not written, and says what can be done with it.
  await page.getByTestId("notes-finalize").click();
  for (const name of ["Share", "Print", "Download", "Edit"]) {
    await expect(page.locator("header").getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(button("Edit")).toHaveCount(0);
  await button("Next card").click();
  await up.click();
  await expect(up).toContainText("un perro");
  await page.getByTestId("notes-download").click();
  await expect(page.getByRole("menuitem")).toHaveCount(3);
  await expectAccessible(page, "a finished note's downloads");
});
