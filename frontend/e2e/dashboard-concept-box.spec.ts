/**
 * Journey — the dashboard stage's concept box: the Tree page's tools in a
 * small box over the graph.
 *
 * Search lists matching concepts and opens one; the open concept shows its
 * mastery and the panel's actions and closes back to the search; Filters
 * picks a course (offering Add concept) and a mastery tier; a click on the
 * graph opens a concept in the box (the page stays on the dashboard); and
 * `/dashboard?node=<id>` (where a quiz from the box comes back) opens it.
 */
import { expect, test } from "./support/fixtures";

test("desktop: the concept box searches, opens, filters, and answers ?node=", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard");

  const box = page.getByTestId("stage-concept-box");
  await expect(box).toBeVisible();
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();

  // Search: the matching concepts, then one opened in the box.
  await box.getByRole("searchbox", { name: "Search concepts" }).fill("a");
  const results = page.getByTestId("stage-concept-results");
  await expect(results.getByRole("button").first()).toBeVisible();
  const first = results.getByRole("button").first();
  const testId = (await first.getAttribute("data-testid"))!;
  const conceptId = testId.replace("stage-concept-result-", "");
  const name = (await first.locator("span").nth(1).textContent())!.trim();
  await first.click();

  const detail = page.getByTestId("stage-concept-detail");
  await expect(detail.getByRole("heading", { name })).toBeVisible();
  await expect(detail.getByRole("button", { name: /Learn this/ })).toBeVisible();
  await expect(detail.getByRole("button", { name: /Quick quiz/ })).toBeVisible();
  await expect(detail.getByTestId("tree-node-recent-quizzes")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Close: back to the search, which still holds the query.
  await detail.getByRole("button", { name: "Close detail panel" }).click();
  await expect(detail).toHaveCount(0);
  await box.getByRole("searchbox", { name: "Search concepts" }).fill("");

  // Filters: a course (Add concept appears) and a tier, counted on the button.
  await page.getByTestId("stage-concept-filters").click();
  const course = box.getByRole("group", { name: "Course" }).getByRole("button").first();
  await course.click();
  await expect(course).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("graph-add-concept")).toBeVisible();
  await box.getByRole("button", { name: "Struggling" }).click();
  await expect(page.getByTestId("stage-concept-filter-count")).toHaveText("2");
  await box.getByRole("button", { name: "All" }).click();
  await course.click();
  await expect(page.getByTestId("stage-concept-filter-count")).toHaveCount(0);

  // A click on the graph opens that concept in the box, not the tutor. The
  // node is one in the open: below the greeting, right of the box, left of
  // the cards.
  const hero = (await page.getByTestId("dashboard-stage-hero").boundingBox())!;
  const boxRight = (await box.boundingBox())!.x + (await box.boundingBox())!.width;
  const cardsLeft = (await page.getByTestId("dashboard-stage-panels").boundingBox())!.x;
  const nodes = page.locator("[data-testid='graph-node']");
  let clicked = false;
  for (let i = 0; i < (await nodes.count()) && !clicked; i++) {
    const b = await nodes.nth(i).boundingBox();
    if (!b || b.y < hero.y + hero.height + 12 || b.x < boxRight + 12 || b.x + b.width > cardsLeft - 12) continue;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    clicked = true;
  }
  expect(clicked, "a node clear of the box and the cards").toBe(true);
  await expect(detail).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Where a quiz from the box comes back: the concept open again.
  await page.goto(`/dashboard?node=${encodeURIComponent(conceptId)}`);
  await expect(page.getByTestId("stage-concept-detail").getByRole("heading", { name })).toBeVisible();
});
