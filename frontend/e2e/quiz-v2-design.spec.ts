/**
 * Quiz v2 against its design, measured (takeover brief §4 and §11).
 *
 * The visual layer is a port of `Quiz Simulation.dc.html`. This walks the
 * session into the states the reference captures were taken in, measures
 * the same named parts, and fails on any value that differs and is not in
 * `APPROVED` below. The list of approved differences is the brief's §4,
 * written out as values; nothing else is allowed to differ.
 *
 * It needs the reference captures, which are not in git (they are large
 * and reproducible): `node e2e/design/capture-prototype.mjs` writes them.
 * Without them this skips, and says so.
 *
 * Each state's full list, approved and not, is written to
 * `e2e/design/out/report/<state>.md`, with the app's screenshot beside the
 * prototype's in `e2e/design/out/app/`.
 *
 * Function mode: the items are the fixture items, not a model's. The
 * prototype asks about mitosis and the fixture about something else, which
 * is why text-sized widths are not compared (`support/designDiff.ts`).
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  compare,
  measure,
  PROTOTYPE_DIR,
  reference,
  report,
  save,
  unapproved,
  type Approved,
  type CompareOptions,
} from "./support/designDiff";
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { openQuizV2, openSetup, pickTypes, startSession } from "./support/quizV2";
import { settle } from "./support/viewports";

const APP_SHOTS = path.resolve(__dirname, "design/out/app");

/** The prototype's part names, as selectors in the app. */
const SESSION_PARTS: Record<string, string> = {
  header: '[data-testid="quiz-v2-header"]',
  leaveButton: '[data-testid="quiz-v2-leave"]',
  progressBar: '[data-testid="quiz-v2-progress"] [role="progressbar"]',
  progressFill: '[data-testid="quiz-v2-progress"] [role="progressbar"] > div',
  progressLabel: '[data-testid="quiz-v2-progress"] > span',
  stopwatch: '[data-testid="quiz-v2-stopwatch"]',
  stopwatchTime: '[data-testid="quiz-v2-stopwatch-time"]',
  stopwatchPauseButton: '[data-testid="quiz-v2-stopwatch-pause"]',
  stopwatchHideButton: '[data-testid="quiz-v2-stopwatch-hide"]',
  xpValue: '[data-testid="quiz-v2-header"] [data-testid="quiz-v2-xp"] > span',
  shortcutsButton: '[data-testid="quiz-v2-shortcuts-toggle"]',
  chipRow: ':has(> [data-testid="quiz-v2-meta"])',
  chipRowInner: '[data-testid="quiz-v2-meta"]',
  conceptChip: '[data-testid="quiz-v2-concept"]',
  sourceChip: '[data-testid="quiz-v2-source"]',
  questionTimer: '[data-testid="quiz-v2-item-time"]',
  infoBanner: '[data-testid="quiz-v2-warmup"]',
  contentColumn: '[data-testid="quiz-v2-column"]',
  prompt: '[data-testid="quiz-v2-prompt"]',
  howToAnswerButton: '[data-testid="quiz-v2-how-to"]',
  howToAnswerPopover: '[data-testid="quiz-v2-how-to-popover"]',
  optionList: '[data-testid="quiz-v2-mc"]',
  optionRows: '[data-testid="quiz-v2-mc"] [role="radio"]',
  footer: '[data-testid="quiz-v2-footer"]',
  hintKey: '[data-testid="quiz-v2-hint"]',
  guideKey: '[data-testid="quiz-v2-guide-open"]',
  wagerPill: '[data-testid="quiz-v2-footer"] [data-testid="quiz-v2-wager"]',
  wagerUnsure: '[data-testid="quiz-v2-wager-unsure"]',
  wagerFairly: '[data-testid="quiz-v2-wager-fairly"]',
  wagerCertain: '[data-testid="quiz-v2-wager-certain"]',
  wagerCaption: '[data-testid="quiz-v2-wager-caption"]',
  skipKey: '[data-testid="quiz-v2-skip"]',
  checkKey: '[data-testid="quiz-v2-check"]',
  verdictBanner: '[data-testid="quiz-v2-feedback"]',
  verdictIcon: '[data-testid="quiz-v2-feedback"] > [role="img"]',
  verdictLabel: '[data-testid="quiz-v2-verdict"]',
  // The prototype puts "Attempt 1 of 2" where the XP goes.
  verdictXp:
    '[data-testid="quiz-v2-feedback"] :is([data-testid="quiz-v2-xp"], [data-testid="quiz-v2-attempt"])',
  verdictText: '[data-testid="quiz-v2-explanation"]',
  whyPanel: '[data-testid="quiz-v2-why-panel"]',
  sourceKey: '[data-testid="quiz-v2-source-key"]',
  whyKey: '[data-testid="quiz-v2-why-open"]',
  // One key, as in the prototype: Continue, or Try again in its place.
  continueKey: ':is([data-testid="quiz-v2-next"], [data-testid="quiz-v2-try-again"])',
  shortcutsPopover: '[data-testid="quiz-v2-shortcuts"]',
  leaveDialog: ':has(> [data-testid="quiz-v2-leave-dialog"])',
  leaveDialogKeepGoing: '[data-testid="quiz-v2-leave-stay"]',
  leaveDialogLeave: '[data-testid="quiz-v2-leave-confirm"]',
  notification: '[data-testid="quiz-v2-toast"]',
};

/** Whose width is the design's and not their text's. */
const FIXED_WIDTH = [
  "header", "footer", "contentColumn", "chipRowInner", "leaveButton", "howToAnswerButton",
  "shortcutsButton", "optionList", "optionRows", "verdictBanner", "verdictIcon", "whyPanel",
  "leaveDialog", "howToAnswerPopover",
];

/** Whose type is their own, and whose text can wrap (`support/designDiff.ts`). */
const TEXT = [
  "progressLabel", "stopwatchTime", "xpValue", "conceptChip", "sourceChip", "questionTimer",
  "prompt", "hintKey", "guideKey", "sourceKey", "skipKey", "checkKey", "whyKey", "continueKey",
  "wagerUnsure", "wagerFairly", "wagerCertain", "wagerCaption",
  "verdictLabel", "verdictXp", "verdictText", "leaveDialogKeepGoing", "leaveDialogLeave",
];
const LINES = ["prompt", "verdictLabel", "verdictText", "wagerCaption"];

/** Layout, not look. */
const SKIP: Record<string, readonly string[]> = {
  // Centred by `margin-inline: auto` here and by a flex parent there.
  chipRowInner: ["margin"],
  contentColumn: ["margin", "height"],
  // Its colour is only what its children inherit, and each child that
  // shows text is measured itself.
  verdictBanner: ["margin", "height", "color"],
  // A drawn tick or cross: no text colour is involved.
  verdictIcon: ["color"],
  // One line or two, by how long this question's explanation is.
  verdictText: ["height"],
  // Four rows and their gaps: follows the approved row height.
  optionList: ["height"],
  // The app's box holds more than the one paragraph the design has.
  whyPanel: ["height", "gap"],
  // One label and nothing beside it: there is no gap to see.
  continueKey: ["gap"],
  leaveDialogKeepGoing: ["gap"],
  leaveDialogLeave: ["gap"],
  howToAnswerPopover: ["height"],
  leaveDialog: ["height"],
  shortcutsPopover: ["height"],
};

/**
 * Brief §4, as values. The quiz is sized against the app it lives in: the
 * keys, rows, chips and bands are the app's own sizes, not the prototype's.
 */
const SIZE = "brief §4: sized against the app";
/** What an approved size carries with it (brief §4, "What the six sizes carry"). */
const KEY = `${SIZE}: at 40 the footer key is the simulation's own 40px key (:607), 14px/700, 16px a side, 12px corners`;
const CHECK = `${SIZE}: Check and Continue keep their proportion of a 40px key (17/56 and 40/56 of it)`;
const ROW = `${SIZE}: the option row's insets keep their proportion of its 48 (0.8 of 60)`;
const BAND = `${SIZE}: the header's own controls keep their proportion of its 60 (0.8 of 76)`;
const CHIPS = `${SIZE}: the chip row is its 28px chips plus the same 8 above and below`;
const WAGER = `${SIZE}: the wager track keeps its proportion of the 76px footer (0.8 of 100)`;
const DIALOG =
  "the app's shared Dialog draws the card (16px corners, a hairline, --shadow-lg), as it does for every dialog in the app";
const STEM = `${SIZE}: the "?" stays centred on the first line of a 22px prompt`;

const keys = (parts: string[], entries: [string, string][]): Approved[] =>
  parts.flatMap((part) => entries.map(([prop, app]) => ({ part, prop, app, why: KEY })));

const APPROVED: Approved[] = [
  // The six the owner approved.
  { part: "header", prop: "height", app: "60px", why: `${SIZE} (header 76→60)` },
  { part: "footer", prop: "height", app: "76px", why: `${SIZE} (footer 100→76)` },
  { part: "conceptChip", prop: "height", app: "28px", why: `${SIZE} (chips 36→28)` },
  { part: "sourceChip", prop: "height", app: "28px", why: `${SIZE} (chips 36→28)` },
  { part: "prompt", prop: "font-size", app: "22px", why: `${SIZE} (stem 28→22)` },
  { part: "prompt", prop: "line-height", app: "28.6px", why: `${SIZE} (stem 28→22, same 1.3)` },
  { part: "prompt", prop: "height", app: "28.6px", why: `${SIZE} (stem 28→22, one line)` },
  { part: "prompt", prop: "letter-spacing", app: "-0.22px", why: `${SIZE} (stem 28→22, same -0.01em)` },
  { part: "optionRows", prop: "height", app: "48px", why: `${SIZE} (option rows 60→48)` },
  ...["hintKey", "guideKey", "sourceKey", "skipKey", "checkKey", "continueKey", "whyKey"].map(
    (part): Approved => ({ part, prop: "height", app: "40px", why: `${SIZE} (footer keys 56→40)` }),
  ),

  // What those six carry with them. Each is the same decision seen on a
  // neighbouring property, written out so none of it is taken on trust.
  ...keys(["hintKey", "guideKey", "sourceKey", "skipKey", "whyKey"], [
    ["font-size", "14px"],
    ["border-radius", "12px"],
    ["padding", "0px 16px"],
  ]),
  // The dialog's two keys are the same key: the owner's reason for 40 was
  // that a quiz control should be the size of the app's own (`.btn--lg`),
  // and a 52px key in a dialog over a 40px footer is the thing that
  // decision removed.
  ...keys(["leaveDialogKeepGoing", "leaveDialogLeave"], [
    ["height", "40px"],
    ["font-size", "14px"],
    ["border-radius", "12px"],
    ["padding", "0px 16px"],
  ]),
  // The leave dialog is the app's one Dialog (focus trap, Escape, scrim,
  // scroll lock): its card is every other dialog's card.
  { part: "leaveDialog", prop: "border-radius", app: "16px", why: DIALOG },
  { part: "leaveDialog", prop: "box-shadow", app: "rgba(25, 37, 11, 0.1) 0px 20px 48px 0px, rgba(25, 37, 11, 0.04) 0px 4px 8px 0px", why: DIALOG },
  ...["top", "right", "bottom", "left"].map(
    (side): Approved => ({ part: "leaveDialog", prop: `border-${side}-width`, app: "1px", why: DIALOG }),
  ),
  { part: "checkKey", prop: "font-size", app: "14px", why: CHECK },
  { part: "checkKey", prop: "border-radius", app: "12px", why: KEY },
  { part: "checkKey", prop: "padding", app: "0px 28px", why: CHECK },
  { part: "continueKey", prop: "font-size", app: "14px", why: CHECK },
  { part: "continueKey", prop: "border-radius", app: "12px", why: KEY },
  { part: "continueKey", prop: "padding", app: "0px 28px", why: CHECK },
  { part: "optionRows", prop: "padding", app: "9px 14px", why: ROW },
  { part: "optionRows", prop: "gap", app: "12px", why: ROW },
  { part: "leaveButton", prop: "width", app: "32px", why: BAND },
  { part: "leaveButton", prop: "height", app: "32px", why: BAND },
  { part: "chipRow", prop: "height", app: "44px", why: CHIPS },
  { part: "chipRowInner", prop: "height", app: "28px", why: CHIPS },
  { part: "howToAnswerButton", prop: "margin", app: "-2px 0px 0px", why: STEM },
  {
    part: "progressBar",
    prop: "box-shadow",
    app: "rgba(0, 0, 0, 0.06) 0px 2px 0px 0px inset",
    why: "the app's well token (--surface-well): the same 6% shade, black for the design's warm black",
  },
  { part: "wagerPill", prop: "height", app: "40px", why: WAGER },
  { part: "wagerPill", prop: "padding", app: "4px", why: WAGER },
  ...["wagerUnsure", "wagerFairly", "wagerCertain"].flatMap((part): Approved[] => [
    { part, prop: "height", app: "32px", why: WAGER },
    { part, prop: "padding", app: "0px 14px", why: WAGER },
    { part, prop: "font-size", app: "13px", why: WAGER },
  ]),
];

interface Tally {
  state: string;
  bugs: number;
  approved: number;
  missing: string[];
  file: string;
}

async function check(
  page: Page,
  id: string,
  tallies: Tally[],
  options: Pick<CompareOptions, "notHere" | "order"> = {},
): Promise<void> {
  const design = reference(id);
  if (!design) throw new Error(`no reference capture for ${id}`);
  // Off every control: a hover colour is the app's own and the design has
  // none to compare it with. (The left margin, beside the column.)
  await page.mouse.move(4, 450);
  await settle(page);
  const app = await measure(page, SESSION_PARTS);
  const result = compare(design, app, {
    fixedWidth: FIXED_WIDTH,
    approved: APPROVED,
    text: TEXT,
    lines: LINES,
    skip: SKIP,
    ...options,
  });
  const file = save(id, report(result, options.notHere), app);
  fs.mkdirSync(APP_SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(APP_SHOTS, `${id}.png`) });
  tallies.push({
    state: id,
    bugs: unapproved(result).length,
    approved: result.differences.length - result.differences.filter((d) => !d.approved).length,
    missing: result.missing,
    file,
  });
}

test.describe("quiz v2: the session against its design", () => {
  test.skip(
    !fs.existsSync(path.join(PROTOTYPE_DIR, "session-mc-default.json")),
    "no reference captures: run `node e2e/design/capture-prototype.mjs` first",
  );

  test("every measured value is the design's, or an approved difference", async ({ page }) => {
    test.setTimeout(240_000);
    // The design's own frame, at 1×.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openQuizV2(page);
    await showXp(page);
    await openSetup(page);
    await pickTypes(page, ["mc"]);
    await startSession(page);
    const tallies: Tally[] = [];

    // The prototype's first question is a warm-up; the fixture's is not.
    const noWarmUp = { infoBanner: "the fixture's first item is not a prerequisite warm-up" };
    // The design prints a stake under a set wager ("+10 / −5"). Those are
    // the old per-answer XP rules; brief §5f withholds them until the owner
    // writes mastery-XP copy, so with a wager set the line is empty.
    const noStake = { ...noWarmUp, wagerCaption: "brief §5f: the stake line is withheld" };

    await check(page, "session-mc-default", tallies, { notHere: noWarmUp });

    await page.getByTestId("quiz-v2-how-to").click();
    await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeVisible();
    await check(page, "session-how-to-answer", tallies, { notHere: noWarmUp });
    await page.getByTestId("quiz-v2-how-to").click();

    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
    await check(page, "session-shortcuts", tallies, { notHere: noWarmUp });
    await page.getByTestId("quiz-v2-shortcuts-toggle").click();

    await page.getByTestId("quiz-v2-leave").click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
    await check(page, "session-leave-dialog", tallies, { notHere: noWarmUp });
    await page.getByTestId("quiz-v2-leave-stay").click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeHidden();

    // The design picks its second option, which is its right answer; the
    // fixture's right answer is its first.
    const picked = { optionRows: [1, 0, 2, 3] };
    await page.getByTestId("quiz-v2-option-0").click();
    await check(page, "session-mc-option-selected-no-wager", tallies, { notHere: noWarmUp, order: picked });

    await page.getByTestId("quiz-v2-wager-fairly").click();
    await check(page, "session-mc-answered", tallies, { notHere: noStake, order: picked });

    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    await check(page, "session-mc-correct", tallies, { notHere: noStake, order: picked });

    await page.getByTestId("quiz-v2-why-open").click();
    await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
    await check(page, "session-mc-correct-why-open", tallies, { notHere: noStake, order: picked });

    settleUp(tallies);
  });

  test("a miss, and the second miss, are the design's too", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openQuizV2(page);
    await showXp(page);
    await openSetup(page);
    await pickTypes(page, ["mc"]);
    await startSession(page);
    const tallies: Tally[] = [];
    const noWarmUp = {
      infoBanner: "the fixture's first item is not a prerequisite warm-up",
      wagerCaption: "brief §5f: the stake line is withheld",
    };

    // The first miss: one more try on offer, the key still withheld.
    await page.getByTestId("quiz-v2-option-1").click();
    await page.getByTestId("quiz-v2-wager-fairly").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-try-again")).toBeVisible();
    // The design's miss is its first option; here it is the second.
    await check(page, "session-mc-wrong-try-again", tallies, {
      notHere: noWarmUp,
      order: { optionRows: [1, 0, 2, 3] },
    });

    // The second: the key is shown, and help turns into review.
    await page.getByTestId("quiz-v2-try-again").click();
    await page.getByTestId("quiz-v2-option-2").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-next")).toBeVisible();
    // Design: first wrong, second right. Here: third wrong, first right.
    await check(page, "session-mc-wrong", tallies, {
      notHere: noWarmUp,
      order: { optionRows: [2, 0, 1, 3] },
    });

    settleUp(tallies);
  });
});

/**
 * The XP parts are drawn only when `mastery_xp` is on. It is a global flag
 * and switching it on anywhere real is the owner's decision; this is the
 * slot's throwaway database, reset before the next test, so the header's
 * XP and the banner's XP line can be measured like everything else.
 */
async function showXp(page: Page): Promise<void> {
  await queryRaw(
    `INSERT INTO feature_flags (key, default_variant) VALUES ('mastery_xp', 'on')
     ON CONFLICT (key) DO UPDATE SET default_variant = 'on'`,
  );
  // The backend reads flags from a snapshot it re-validates every few
  // seconds, so a session started straight away is still an XP-less one.
  await expect
    .poll(
      async () => {
        const answer = await page.request.get(new URL("/api/flags", page.url()).toString());
        return ((await answer.json()) as { flags?: Record<string, string> }).flags?.mastery_xp;
      },
      { timeout: 45_000, message: "the backend never saw mastery_xp switched on" },
    )
    .toBe("on");
}

/** Every state's count in one message, and a failure if any is not zero. */
function settleUp(tallies: Tally[]): void {
  const summary = tallies
    .map((t) => `${t.state}: ${t.bugs} not approved, ${t.approved} approved${t.missing.length > 0 ? `, missing ${t.missing.join(" ")}` : ""}`)
    .join("\n");
  const total = tallies.reduce((sum, t) => sum + t.bugs + t.missing.length, 0);
  expect(total, `differences from the design (full lists in ${path.dirname(tallies[0].file)}):\n${summary}`).toBe(0);
}
