/**
 * Quiz v2's motion, in a browser (handoff §5; `lib/quizV2/motion.ts`).
 *
 * `motion.test.ts` pins the constants to the stylesheet. That says the
 * numbers are written down consistently; it does not say any element on
 * the page is animated by them. A class dropped in a refactor, a Tailwind
 * utility overriding a module rule, a keyframe that fights the element's
 * own positioning: all of those leave the unit test green.
 *
 * So this reads what the browser resolved, on the elements themselves:
 * which animation, how long, on what curve. It does not time anything
 * with a clock, which is how motion tests become flaky; the computed
 * style is the browser's own statement of what it will run.
 *
 * And it checks the two things a number cannot: that the toast ends up
 * centred (its keyframe used to carry a second -50%), and that
 * `prefers-reduced-motion` turns movement into a short fade and removes
 * the shake. The app's own reset runs every animation for 0.01ms; the
 * handoff asks the quiz for a 120ms fade instead, so the fade has to be
 * seen surviving that reset.
 *
 * Function mode: the items are the fixture items, not a model's.
 */
import type { Locator, Page } from "@playwright/test";

import { QUIZ_DURATION_MS, QUIZ_EASE, QUIZ_GLOBAL_BACKED } from "../src/lib/quizV2/motion";

import { expect, test } from "./support/fixtures";
import { openQuizV2, openSetup, pickTypes, startSession } from "./support/quizV2";
import { settle } from "./support/viewports";

/** `320` → `0.32s`, as computed style writes a duration. */
const seconds = (ms: number): string => `${ms / 1000}s`;

/** A 4-tuple as computed style writes a curve; the two keywords stay keywords. */
function curve(points: readonly number[]): string {
  const text = points.join(", ");
  if (text === QUIZ_EASE.ease.join(", ")) return "ease";
  if (text === QUIZ_EASE.decel.join(", ")) return "ease-out";
  if (text === QUIZ_EASE.accel.join(", ")) return "ease-in";
  return `cubic-bezier(${text})`;
}

interface Motion {
  animationName: string;
  animationDuration: string;
  animationTimingFunction: string;
  transitionProperty: string;
  transitionDuration: string;
  transitionTimingFunction: string;
}

async function motionOf(target: Locator): Promise<Motion> {
  return target.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      animationName: cs.animationName,
      animationDuration: cs.animationDuration,
      animationTimingFunction: cs.animationTimingFunction,
      transitionProperty: cs.transitionProperty,
      transitionDuration: cs.transitionDuration,
      transitionTimingFunction: cs.transitionTimingFunction,
    };
  });
}

/** One transition's duration and curve, by the property it moves. */
function transitionFor(motion: Motion, property: string): { duration: string; curve: string } {
  const properties = motion.transitionProperty.split(", ");
  const index = properties.indexOf(property);
  expect(index, `no transition on ${property} (has: ${motion.transitionProperty})`).toBeGreaterThanOrEqual(0);
  const durations = motion.transitionDuration.split(", ");
  // A curve has commas of its own, so split on the ones outside brackets.
  const curves = motion.transitionTimingFunction.split(/, (?![^(]*\))/);
  return { duration: durations[index % durations.length], curve: curves[index % curves.length] };
}

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await openSetup(page);
  await pickTypes(page, ["mc"]);
  await startSession(page);
}

test.describe("quiz v2: motion", () => {
  test("the session's elements run the simulation's timings", async ({ page }) => {
    test.setTimeout(180_000);
    await mcSession(page);

    // The question slides in: one curve for the travel, a plainer one for
    // the fade (`Quiz Simulation.dc.html`:1457).
    const column = await motionOf(page.getByTestId("quiz-v2-column"));
    expect(column.animationName).toMatch(/qsSlide.*, .*qsSlideOpacity/);
    expect(column.animationDuration).toBe(`${seconds(QUIZ_DURATION_MS.slide)}, ${seconds(QUIZ_DURATION_MS.slide)}`);
    expect(column.animationTimingFunction).toBe(`${curve(QUIZ_EASE.slide)}, ${curve(QUIZ_EASE.decel)}`);

    // A key goes down fast and changes colour slower (:139, :266).
    const check = await motionOf(page.getByTestId("quiz-v2-check"));
    expect(transitionFor(check, "transform")).toEqual({ duration: seconds(QUIZ_DURATION_MS.press), curve: "ease" });
    expect(transitionFor(check, "box-shadow")).toEqual({ duration: seconds(QUIZ_DURATION_MS.press), curve: "ease" });
    expect(transitionFor(check, "background")).toEqual({ duration: seconds(QUIZ_DURATION_MS.tone), curve: "ease" });

    // The progress bar overshoots a little as it fills (:189).
    const fill = await motionOf(page.getByTestId("quiz-v2-progress").locator('[class*="progressFill"]'));
    expect(transitionFor(fill, "width")).toEqual({
      duration: seconds(QUIZ_DURATION_MS.progress),
      curve: curve(QUIZ_EASE.overshoot),
    });

    // A dark Check still takes the click, and answers with a toast (:827).
    // (`force`: Playwright will not click an `aria-disabled` control, and
    // that it still answers is the point.)
    await page.getByTestId("quiz-v2-check").click({ force: true });
    const toast = page.getByTestId("quiz-v2-toast");
    await expect(toast).toBeVisible();
    const note = await motionOf(toast);
    expect(note.animationName).toContain("qsNote");
    expect(note.animationDuration).toBe(seconds(QUIZ_GLOBAL_BACKED.note.durationMs));
    expect(note.animationTimingFunction).toBe(curve(QUIZ_GLOBAL_BACKED.note.ease));
    // Centred once it has landed. The keyframe used to hold a second -50%
    // on top of the element's own, parking it half its width to the left.
    await settle(page);
    const centre = await toast.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.left + box.width / 2 - window.innerWidth / 2;
    });
    expect(Math.abs(centre), `the toast sits ${centre}px off centre`).toBeLessThanOrEqual(1);

    // A correct answer pops (:1503).
    await page.getByTestId("quiz-v2-wager-certain").click();
    await page.getByTestId("quiz-v2-option-0").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    const answer = await motionOf(page.getByTestId("quiz-v2-question").locator('[class*="pop"]'));
    expect(answer.animationName).toContain("qsPop");
    expect(answer.animationDuration).toBe(seconds(QUIZ_DURATION_MS.pop));
    expect(answer.animationTimingFunction).toBe("ease");

    // Continue: the answered question leaves to the left before the next
    // one is mounted (`slideTo()`, :1051). The exit is 190ms, so it is
    // caught by asking the page to remember any animation that starts.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __quizAnimations: string[] }).__quizAnimations = seen;
      document.addEventListener("animationstart", (event) => {
        const target = event.target as HTMLElement;
        const cs = getComputedStyle(target);
        seen.push(
          `${target.dataset.testid ?? ""}|${event.animationName}|${cs.animationDuration}|${cs.animationTimingFunction}`,
        );
      });
    });
    // (The fixture asks the same thing five times, so the label is what
    // says the question changed.)
    await expect(page.getByTestId("quiz-v2-progress")).toContainText("Question 1 of");
    await page.getByTestId("quiz-v2-next").click();
    await expect(page.getByTestId("quiz-v2-progress")).toContainText("Question 2 of");
    await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();
    const seen = await page.evaluate(
      () => (window as unknown as { __quizAnimations: string[] }).__quizAnimations,
    );
    const exit = seen.find((line) => line.startsWith("quiz-v2-column|") && line.includes("qsSlideOut"));
    expect(exit, `no exit among: ${seen.join(" ; ")}`).toBeDefined();
    expect(exit).toContain(`|${seconds(QUIZ_DURATION_MS["slide-out"])}|${curve(QUIZ_EASE.accel)}`);
    // ...and the next one then slides in, after it and not instead of it.
    const entered = seen.findIndex((line) => line.startsWith("quiz-v2-column|") && /qsSlide(?!Out)/.test(line));
    expect(entered).toBeGreaterThan(seen.indexOf(exit!));
  });

  test("reduced motion: a short fade for the question, no shake for a wrong answer", async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mcSession(page);

    const column = await motionOf(page.getByTestId("quiz-v2-column"));
    expect(column.animationName).toContain("qsFade");
    expect(column.animationName).not.toContain("qsSlide");
    expect(column.animationDuration).toBe(seconds(QUIZ_DURATION_MS.reduced));

    // The progress bar's fill jumps: no width transition is left to run.
    const fill = await motionOf(page.getByTestId("quiz-v2-progress").locator('[class*="progressFill"]'));
    expect(fill.transitionProperty).not.toContain("width");

    // Wrong: marked, and nothing moves.
    await page.getByTestId("quiz-v2-wager-certain").click();
    await page.getByTestId("quiz-v2-option-1").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    const shaken = page.getByTestId("quiz-v2-question").locator('[class*="shake"]');
    await expect(shaken).toHaveCount(1);
    expect((await motionOf(shaken)).animationName).toBe("none");
  });
});
