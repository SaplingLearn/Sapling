/**
 * Journey — the calendar survives an undated assignment, and gives it a date.
 *
 * Promoted regression for the /calendar crash: `assignments.due_date` has
 * been nullable since 0012 (gradebook items and Gradescope imports may carry
 * no date), but the old month grid called `a.due_date.slice(0, 10)` on every
 * row. One undated assignment threw "Cannot read properties of null
 * (reading 'slice')" and the whole screen fell into the error boundary,
 * with "Try again" re-crashing on the same data.
 *
 * The undated row is created the way real users create one — the gradebook
 * "add assignment" modal with only a title — and DB truth confirms it really
 * is NULL before the calendar is opened. Then the calendar must render (no
 * error boundary), list the item under "No date yet", refuse to save it
 * without a date (it never invents one: the row stays NULL), and save the
 * date the student picks.
 *
 * Test-mode clock note: the e2e frontend runs with the frozen clock
 * 2026-03-11; the Spring 2026 chip is selected explicitly anyway.
 */
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";

const TITLE = "Undated participation";

test("an assignment with no due date does not crash the calendar", async ({ page }) => {
  await page.goto("/gradebook");
  await page.getByRole("button", { name: "Spring 2026", exact: true }).click();
  await page
    .getByRole("grid", { name: "Courses" })
    .getByRole("link")
    .filter({ hasText: "CS101" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Introduction to Computer Science" }),
  ).toBeVisible();

  await page.getByTestId("gradebook-add-assignment").click();
  await page.getByTestId("gradebook-assignment-title").fill(TITLE);
  await page.getByTestId("gradebook-assignment-save").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // DB truth: the precondition this journey exists for. If the modal ever
  // starts defaulting a date, this stops covering the crash — fail loudly.
  await expect
    .poll(async () => {
      const rows = await queryRaw(
        `SELECT due_date FROM assignments WHERE title = $1`,
        [TITLE],
      );
      return rows.map((r) => r.due_date);
    })
    .toEqual([null]);

  await page.goto("/calendar");
  await expect(page.getByTestId("calendar-v2")).toHaveAttribute("data-view", "agenda");
  await expect(page.getByText("We hit a snag")).toHaveCount(0);

  const undated = page.getByTestId("calendar-undated");
  await expect(undated).toContainText("No date yet");
  await expect(undated).toContainText(TITLE);

  // Set a date opens the item's form with no date in it.
  await undated.getByRole("button", { name: `Set a date for ${TITLE}` }).click();
  const panel = page.getByTestId("calendar-panel");
  await expect(panel.getByTestId("calendar-field-date")).toHaveValue("");

  // Saving without one is refused, and nothing is written: the empty date
  // input used to go out as due_date "", which the DATE column rejects.
  await panel.getByTestId("calendar-panel-save").click();
  await expect(panel.getByRole("alert")).toHaveText("Pick a date.");
  const dueDates = async (title: string) =>
    (await queryRaw(`SELECT due_date::text AS due FROM assignments WHERE title = $1`, [title])).map((r) => r.due);
  expect(await dueDates(TITLE)).toEqual([null]);

  // With a date (and an edited name) it saves, and leaves the undated list.
  await panel.getByTestId("calendar-field-title").fill(`${TITLE} (edited)`);
  await panel.getByTestId("calendar-field-date").fill("2026-03-25");
  await panel.getByTestId("calendar-panel-save").click();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => dueDates(`${TITLE} (edited)`)).toEqual(["2026-03-25"]);
  await expect(page.getByTestId("calendar-undated")).toHaveCount(0);
  await expect(page.getByTestId("calendar-agenda")).toContainText(`${TITLE} (edited)`);
});
