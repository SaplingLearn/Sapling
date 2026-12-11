/**
 * Journey — a course is added into the term the hub names, including a term
 * that has not started yet (the Spring 2027 rollover).
 *
 * Before: the Courses & Semesters hub built its tabs from the terms the
 * student already held, and sent the persisted tab with every add. A term
 * with no course in it had no tab, so nobody could enroll into the coming
 * semester; after a rollover a leftover "Fall 2026" tab enrolled new courses
 * into the term that had ended.
 *
 * This journey pins the fixed contract end to end:
 *
 *   1. The hub offers a tab for an upcoming term the student holds nothing
 *      in (Spring 2027: seeded by 20261203094239_terms_through_spring_2028).
 *   2. With that tab picked, the add area says where a course will land.
 *   3. Adding a course creates ONE enrollment, in that term, on the term's
 *      sectionless offering (raw-SQL readback, not through the API).
 *
 * Seeded data (db/seed_local_rich.py): rich-user-active holds CS101, MATH210,
 * BIO110 and ENG150, and not CHEM121, whose only offerings are Fall 2025 and
 * Spring 2026. Selectors: the `dashboard` testid surface for the hub trigger,
 * the "Search courses" field and `manage-courses-add-term` inside it; the tabs are
 * plain buttons selected by role/name, as in semester-scope.spec.ts.
 */
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";

const USER = "rich-user-active";
const COURSE_CHEM = "rich-course-chem121";

test("a course is added into an upcoming term picked in the hub", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByTestId("dashboard-course-rows")).toBeVisible({ timeout: 30_000 });

  await page.getByTestId("dashboard-courses-manage").click();

  // 1. A term the student holds nothing in still has a tab.
  await page.getByRole("button", { name: "Spring 2027", exact: true }).click();

  // 2. The add area names the term.
  await expect(page.getByTestId("manage-courses-add-term")).toHaveText("Adding to Spring 2027");

  // 3. Add CHEM121. Its row then reads as taken, in the term it landed in.
  // The list starts as the unfiltered catalog; wait for the search to narrow
  // it to the one match before clicking its Add.
  await page.getByLabel("Search courses").fill("CHEM121");
  const add = page.getByRole("button", { name: "Add", exact: true });
  await expect(add).toHaveCount(1);
  await add.click();
  await expect(
    page.getByRole("button", { name: "Already taken · Spring 2027" }),
  ).toBeVisible();

  const enrollments = await queryRaw(
    `SELECT o.term_id, o.section
       FROM enrollments e
       JOIN course_offerings o ON o.id = e.offering_id
      WHERE e.user_id = $1 AND o.course_id = $2`,
    [USER, COURSE_CHEM],
  );
  expect(enrollments).toEqual([{ term_id: "spring-2027", section: "" }]);
});
