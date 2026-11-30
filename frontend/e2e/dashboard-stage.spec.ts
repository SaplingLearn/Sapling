/**
 * Journey — the dashboard as a graph stage.
 *
 * Desktop (side nav): the knowledge graph fills the page; the streak, today's
 * plan and courses cards float at its right; one button hides or shows all
 * three, and the graph moves to the middle of the page when they hide. That
 * button and the graph's zoom controls share one bar, left of the shell's
 * Report button and below the panels. Phones keep the one-column dashboard.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";

const SLACK = 2;

async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).boundingBox();
  expect(b, testId).not.toBeNull();
  return b!;
}

test("desktop: the panels float beside the graph, and one button hides them all as the graph moves to the centre", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard");

  const stage = page.getByTestId("dashboard-stage");
  await expect(stage).toBeVisible();
  const panels = page.getByTestId("dashboard-stage-panels");
  await expect(panels).toBeVisible();
  // The dashboard's own cards, in the stage's order: streak, today's plan, courses.
  const order = await panels.locator("[data-testid='dashboard-streak'], [data-testid='dashboard-plan'], [data-testid='dashboard-mastery']")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
  expect(order).toEqual(["dashboard-streak", "dashboard-plan", "dashboard-mastery"]);
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();

  // One bar: the panels button, then the zoom controls; left of Report, on
  // its line, and below where the panels end.
  const toggle = page.getByTestId("dashboard-panels-toggle");
  await expect(toggle).toHaveAccessibleName("Hide panels");
  const bar = await box(page, "dashboard-stage-bar");
  const zoom = await box(page, "graph-zoom-controls");
  const toggleBox = await box(page, "dashboard-panels-toggle");
  const report = await box(page, "shell-corner-actions");
  const panelBox = await box(page, "dashboard-stage-panels");
  expect(toggleBox.x + toggleBox.width, "the panels button comes before the zoom controls").toBeLessThanOrEqual(zoom.x + SLACK);
  expect(bar.x + bar.width, "the bar ends before the Report button").toBeLessThanOrEqual(report.x + SLACK);
  expect(Math.abs((bar.y + bar.height / 2) - (report.y + report.height / 2)), "the bar is on Report's line").toBeLessThanOrEqual(SLACK);
  expect(panelBox.y + panelBox.height, "the panels end above the bar").toBeLessThanOrEqual(bar.y + SLACK);
  await expect(page.getByTestId("dashboard-stage-fullscreen")).toHaveCount(0);

  const shownLane = await box(page, "dashboard-stage-graph");
  const stageBox = await box(page, "dashboard-stage");

  await toggle.click();
  // The cards fade out, then leave the page.
  await expect(panels).toHaveCount(0);
  await expect(toggle).toHaveAccessibleName("Show panels");
  const lane = page.getByTestId("dashboard-stage-graph");
  await expect(lane).toHaveAttribute("data-centered", "");
  // The graph keeps its size and lands in the middle of the page.
  await expect.poll(async () => {
    const b = await box(page, "dashboard-stage-graph");
    const laneMid = b.x + b.width / 2;
    const stageMid = stageBox.x + stageBox.width / 2;
    return Math.abs(laneMid - stageMid);
  }, { message: "the graph is centred once the panels hide" }).toBeLessThanOrEqual(SLACK);
  expect(Math.abs((await box(page, "dashboard-stage-graph")).width - shownLane.width)).toBeLessThanOrEqual(SLACK);

  // The choice is kept on this device.
  await page.reload();
  await expect(page.getByTestId("dashboard-stage")).toBeVisible();
  await expect(page.getByTestId("dashboard-stage-panels")).toHaveCount(0);
  await page.getByTestId("dashboard-panels-toggle").click();
  await expect(page.getByTestId("dashboard-stage-panels")).toBeVisible();
});

test("phone: the one-column dashboard, no stage", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByTestId("dashboard-today-column")).toBeVisible();
  await expect(page.getByTestId("dashboard-stage")).toHaveCount(0);
});
