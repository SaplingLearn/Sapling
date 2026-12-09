/**
 * How a student answers each of the 26 quiz v2 types, with the real controls.
 *
 * Every driver reproduces one fixture answer from
 * `backend/tests/quiz_v2_fixtures.py` (`right` or `wrong`) using only what is
 * on screen: clicks, typing, keys, the pointer. Nothing here sets component
 * state; a type whose fixture answer cannot be made this way is a finding,
 * not something to work around.
 *
 * One table, `DRIVERS`: type key -> { right, wrong }, each commented with the
 * fixture answer it reproduces (in the wire shape the server grades).
 *
 * Written answers are marked by the rubric grader, and function mode's
 * grader (`agents/function_handlers_e2e.py::_grader_handler`) credits an
 * answer only when it carries `E2E_GRADER_CORRECT`. So the RIGHT answer to
 * an AI-graded part is the fixture's sentence with that token after it
 * (`credited`); the wrong one is the fixture's own.
 */
import type { Locator, Page } from "@playwright/test";

import type { QuizV2TypeKey } from "./quizV2";

export type Verdict = "right" | "wrong";

type Driver = (page: Page) => Promise<void>;

interface Pair {
  right: Driver;
  wrong: Driver;
}

const id = (page: Page, testid: string): Locator => page.getByTestId(testid);

/** `agents/function_handlers_e2e.py::E2E_GRADER_CORRECT_TOKEN`. */
const GRADER_CORRECT = "E2E_GRADER_CORRECT";

/** A written answer function mode's grader credits. */
const credited = (text: string): string => `${text} ${GRADER_CORRECT}`;

/** Click one testid after another. */
async function clicks(page: Page, testids: string[]): Promise<void> {
  for (const testid of testids) await id(page, testid).click();
}

/** Click `choose(i)` for each i (an option group answered in order). */
async function pick(page: Page, testid: string): Promise<void> {
  await id(page, testid).click();
}

// ── recall ─────────────────────────────────────────────────────────────────

/**
 * mc: right {"selected":[0]}, wrong {"selected":[1]}. The 2nd, 5th and 8th
 * `mc` of a session is the "select all that apply" kind, whose right answer
 * is {"selected":[0,2]} ([0] alone is partly right); [1] is wrong for both.
 */
const mc: Pair = {
  right: async (p) => {
    await pick(p, "quiz-v2-option-0");
    if ((await id(p, "quiz-v2-mc-multi").count()) > 0) await pick(p, "quiz-v2-option-2");
  },
  wrong: (p) => pick(p, "quiz-v2-option-1"),
};

/** tf: right {"value":false} (the "False" key, index 1), wrong {"value":true}. */
const tf: Pair = {
  right: (p) => pick(p, "quiz-v2-tf-1"),
  wrong: (p) => pick(p, "quiz-v2-tf-0"),
};

async function typeBlanks(page: Page, phase: string, structure: string): Promise<void> {
  await id(page, "quiz-v2-blank-phase").fill(phase);
  await id(page, "quiz-v2-blank-structure").fill(structure);
}

/** fill: right {"blanks":{"phase":"Prophase I","structure":"chiasmata"}},
 *  wrong {"blanks":{"phase":"anaphase","structure":"centromere"}}. */
const fill: Pair = {
  right: (p) => typeBlanks(p, "Prophase I", "chiasmata"),
  wrong: (p) => typeBlanks(p, "anaphase", "centromere"),
};

/** short: right {"text":"Crossing over and independent assortment"},
 *  wrong {"text":"Because the cell divides twice"}. */
const short: Pair = {
  right: (p) => id(p, "quiz-v2-short-input").fill("Crossing over and independent assortment"),
  wrong: (p) => id(p, "quiz-v2-short-input").fill("Because the cell divides twice"),
};

// ── exam-style ─────────────────────────────────────────────────────────────

/** data: right {"selected":0}, wrong {"selected":1}. */
const data: Pair = {
  right: (p) => pick(p, "quiz-v2-data-options-option-0"),
  wrong: (p) => pick(p, "quiz-v2-data-options-option-1"),
};

/** passage: right {"parts":{"0":0,"1":3}} (a choice, then the sentence in the
 *  source), wrong {"parts":{"0":1,"1":7}}. */
const passage: Pair = {
  right: (p) => clicks(p, ["quiz-v2-passage-part-0-option-0", "quiz-v2-sentence-3"]),
  wrong: (p) => clicks(p, ["quiz-v2-passage-part-0-option-1", "quiz-v2-sentence-7"]),
};

/** design: right {"roles":{"iv":0,"dv":1,"control":0}},
 *  wrong {"roles":{"iv":1,"dv":0,"control":2}}. */
const design: Pair = {
  right: (p) =>
    clicks(p, ["quiz-v2-role-iv-option-0", "quiz-v2-role-dv-option-1", "quiz-v2-role-control-option-0"]),
  wrong: (p) =>
    clicks(p, ["quiz-v2-role-iv-option-1", "quiz-v2-role-dv-option-0", "quiz-v2-role-control-option-2"]),
};

/** scenario: right {"text":"No crossing over happens, so the homologues
 *  segregate at random and the gametes end up aneuploid."},
 *  wrong {"text":"The cell would simply divide faster than usual here."}. */
const scenario: Pair = {
  right: (p) =>
    id(p, "quiz-v2-scenario-input").fill(
      credited("No crossing over happens, so the homologues segregate at random and the gametes end up aneuploid."),
    ),
  wrong: (p) => id(p, "quiz-v2-scenario-input").fill("The cell would simply divide faster than usual here."),
};

/** why: right {"answer":0,"reason":0}, wrong {"answer":1,"reason":1}. */
const why: Pair = {
  right: (p) => clicks(p, ["quiz-v2-why-answer-option-0", "quiz-v2-why-reason-option-0"]),
  wrong: (p) => clicks(p, ["quiz-v2-why-answer-option-1", "quiz-v2-why-reason-option-1"]),
};

/** case: right {"parts":{"0":0,"1":"Trisomy 21"}},
 *  wrong {"parts":{"0":2,"1":"A normal karyotype"}}. */
const caseType: Pair = {
  right: async (p) => {
    await pick(p, "quiz-v2-case-part-0-option-0");
    await id(p, "quiz-v2-case-part-1-input").fill(credited("Trisomy 21"));
  },
  wrong: async (p) => {
    await pick(p, "quiz-v2-case-part-0-option-2");
    await id(p, "quiz-v2-case-part-1-input").fill("A normal karyotype");
  },
};

// ── concept types ──────────────────────────────────────────────────────────

/** explain: right {"text":"Meiosis I separates the homologous pairs, so each
 *  cell gets one chromosome from each pair instead of both."},
 *  wrong {"text":"Because it happens twice."}. */
const explain: Pair = {
  right: (p) =>
    id(p, "quiz-v2-explain-input").fill(
      credited("Meiosis I separates the homologous pairs, so each cell gets one chromosome from each pair instead of both."),
    ),
  wrong: (p) => id(p, "quiz-v2-explain-input").fill("Because it happens twice."),
};

/** Click an item on the left, then its match on the right. */
async function connectPairs(page: Page, pairs: Record<number, number>): Promise<void> {
  for (const [left, right] of Object.entries(pairs)) {
    await id(page, `quiz-v2-connect-left-${left}`).click();
    await id(page, `quiz-v2-connect-right-${right}`).click();
  }
}

/** connect: right {"pairs":{"0":2,"1":1,"2":3,"3":0}},
 *  wrong {"pairs":{"0":0,"1":3,"2":1,"3":2}}. */
const connect: Pair = {
  right: (p) => connectPairs(p, { 0: 2, 1: 1, 2: 3, 3: 0 }),
  wrong: (p) => connectPairs(p, { 0: 0, 1: 3, 2: 1, 3: 2 }),
};

/** Each cell is the house select: open it, then choose the option's row. */
async function fillGrid(page: Page, cells: number[][]): Promise<void> {
  for (const [r, row] of cells.entries()) {
    for (const [c, option] of row.entries()) {
      await id(page, `quiz-v2-cell-${r}-${c}`).click();
      await id(page, `quiz-v2-cell-${r}-${c}-option-${option}`).click();
    }
  }
}

/** compare: right {"cells":[[0,1],[1,2],[4,3]]}, wrong {"cells":[[1,0],[2,1],[3,4]]}. */
const compare: Pair = {
  right: (p) => fillGrid(p, [[0, 1], [1, 2], [4, 3]]),
  wrong: (p) => fillGrid(p, [[1, 0], [2, 1], [3, 4]]),
};

/** flaw: right {"line":1,"fix":"Homologous chromosomes separate in meiosis I."},
 *  wrong {"line":3,"fix":"It should say two cells."}. */
const flaw: Pair = {
  right: async (p) => {
    await pick(p, "quiz-v2-flaw-lines-option-1");
    await id(p, "quiz-v2-flaw-fix-input").fill(credited("Homologous chromosomes separate in meiosis I."));
  },
  wrong: async (p) => {
    await pick(p, "quiz-v2-flaw-lines-option-3");
    await id(p, "quiz-v2-flaw-fix-input").fill("It should say two cells.");
  },
};

async function sayInDialogue(page: Page, text: string): Promise<void> {
  await id(page, "quiz-v2-dialogue-reply-input").fill(text);
  await id(page, "quiz-v2-dialogue-send").click();
  await id(page, "quiz-v2-turn-0").waitFor();
}

/**
 * dialogue. The fixture's transcript opens with the persona's line
 * ("Meiosis I splits the sister chromatids, right?") and then the student's.
 * On screen the opening is a stem, not a turn, and the student only ever
 * sends their own; so the transcript the UI can produce is the student turn
 * alone. right: "No, meiosis I separates the homologous pairs. The sister
 * chromatids stay joined until anaphase II."; wrong: "Yes, that sounds right
 * to me."
 */
const dialogue: Pair = {
  right: (p) =>
    sayInDialogue(
      p,
      credited("No, meiosis I separates the homologous pairs. The sister chromatids stay joined until anaphase II."),
    ),
  wrong: (p) => sayInDialogue(p, "Yes, that sounds right to me."),
};

// ── visual types ───────────────────────────────────────────────────────────

/** Hold a label chip, then choose the slot it goes in. */
async function labelSlots(page: Page, slots: Record<string, number>): Promise<void> {
  for (const [slot, chip] of Object.entries(slots)) {
    await id(page, `quiz-v2-chip-${chip}`).click();
    await id(page, `quiz-v2-slot-${slot}`).click();
  }
}

/**
 * label. Function mode reaches it on the rich seed's "Cell Membrane": a
 * drawn membrane cross-section with four numbered pins (s1..s4), and chips
 * in slot order (Phospholipid head, Hydrophobic tail, Channel protein,
 * Cholesterol):
 * right {"slots":{"s1":0,"s2":1,"s3":2,"s4":3}},
 * wrong {"slots":{"s1":1,"s2":0,"s3":3,"s4":2}}.
 * One per session: it is asked beside `mc` and walked to.
 */
const label: Pair = {
  right: (p) => labelSlots(p, { s1: 0, s2: 1, s3: 2, s4: 3 }),
  wrong: (p) => labelSlots(p, { s1: 1, s2: 0, s3: 3, s4: 2 }),
};

/**
 * Put the rows in `target` order (item indices, top to bottom) using the
 * "Move up" buttons, the keyboard-reachable path. The list starts as
 * [0, 1, ..., n-1]; this is a selection sort that tracks the list locally.
 */
async function reorder(page: Page, target: number[]): Promise<void> {
  const current = target.map((_x, i) => i);
  for (const [position, wanted] of target.entries()) {
    let at = current.indexOf(wanted);
    while (at > position) {
      await id(page, `quiz-v2-sequence-up-${at}`).click();
      [current[at - 1], current[at]] = [current[at], current[at - 1]];
      at -= 1;
    }
  }
}

/** sequence: right {"order":[1,3,0,2]}, wrong {"order":[2,0,3,1]}. */
const sequence: Pair = {
  right: (p) => reorder(p, [1, 3, 0, 2]),
  wrong: (p) => reorder(p, [2, 0, 3, 1]),
};

/** Draw a polyline on the board; points are 0..1 fractions, y up. */
async function drawStrokes(page: Page, points: number[][]): Promise<void> {
  const board = id(page, "quiz-v2-sketch-board");
  await board.scrollIntoViewIfNeeded();
  const box = await board.boundingBox();
  if (!box) throw new Error("the sketch board has no box");
  const at = ([x, y]: number[]): [number, number] => [box.x + x * box.width, box.y + (1 - y) * box.height];
  const [first, ...rest] = points;
  await page.mouse.move(...at(first));
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(...at(point));
  await page.mouse.up();
}

/** sketch: right {"strokes":[[0.1,0.5],[0.3,0.75],[0.4,1.0],[0.6,1.0],[0.7,0.5],[0.85,0.5],[0.95,0.25]]},
 *  wrong {"strokes":[[0.0,0.1],[0.5,0.2],[1.0,0.95]]}. Drawn with the mouse. */
const sketch: Pair = {
  right: (p) =>
    drawStrokes(p, [[0.1, 0.5], [0.3, 0.75], [0.4, 1.0], [0.6, 1.0], [0.7, 0.5], [0.85, 0.5], [0.95, 0.25]]),
  wrong: (p) => drawStrokes(p, [[0.0, 0.1], [0.5, 0.2], [1.0, 0.95]]),
};

/** Hold an item, then choose its bucket. */
async function sortItems(page: Page, bucketOf: Record<number, number>): Promise<void> {
  for (const [item, bucket] of Object.entries(bucketOf)) {
    await id(page, `quiz-v2-sort-item-${item}`).click();
    await id(page, `quiz-v2-bucket-${bucket}`).click();
  }
}

/** sort: right {"bucket_of":{"0":0,"1":0,"2":1,"3":0,"4":1}},
 *  wrong {"bucket_of":{"0":1,"1":1,"2":0,"3":1,"4":0}}. */
const sort: Pair = {
  right: (p) => sortItems(p, { 0: 0, 1: 0, 2: 1, 3: 0, 4: 1 }),
  wrong: (p) => sortItems(p, { 0: 1, 1: 1, 2: 0, 3: 1, 4: 0 }),
};

/** highlight: right {"spans":[1]}, wrong {"spans":[0]}. */
const highlight: Pair = {
  right: (p) => pick(p, "quiz-v2-span-1"),
  wrong: (p) => pick(p, "quiz-v2-span-0"),
};

/**
 * Move a range input to `percent`. An input that already shows that value
 * fires no change event (React ignores it), and the position and manip
 * sliders both START at a displayed value that is "unanswered", so a student
 * who wants that exact value has to move off it and back. This does the same.
 */
async function slideTo(slider: Locator, percent: number): Promise<void> {
  if ((await slider.inputValue()) === String(percent)) {
    await slider.focus();
    await slider.press("ArrowRight");
    await slider.press("ArrowLeft");
    return;
  }
  await slider.fill(String(percent));
}

async function placeMarkers(page: Page, percents: number[]): Promise<void> {
  for (const [i, percent] of percents.entries()) {
    await slideTo(id(page, `quiz-v2-position-${i}`), percent);
  }
}

/** position: right {"positions":[0.15,0.5,1.0]}, wrong {"positions":[1.0,0.5,0.15]}. */
const position: Pair = {
  right: (p) => placeMarkers(p, [15, 50, 100]),
  wrong: (p) => placeMarkers(p, [100, 50, 15]),
};

// ── calculate and apply ────────────────────────────────────────────────────

async function calcAnswer(page: Page, value: string, unit: string): Promise<void> {
  await id(page, "quiz-v2-calc-value").fill(value);
  await id(page, "quiz-v2-calc-unit").click();
  await id(page, `quiz-v2-calc-unit-option-${unit}`).click();
}

/** calc: right {"value":"1.6","unit":"pg"}, wrong {"value":"3.2","unit":"pg"}. */
const calc: Pair = {
  right: (p) => calcAnswer(p, "1.6", "pg"),
  wrong: (p) => calcAnswer(p, "3.2", "pg"),
};

async function stepValues(page: Page, values: string[]): Promise<void> {
  for (const [i, value] of values.entries()) await id(page, `quiz-v2-step-${i}`).fill(value);
}

/** steps: right {"steps":["3.2","1.6"]}, wrong {"steps":["6.4","6.4"]}. */
const steps: Pair = {
  right: (p) => stepValues(p, ["3.2", "1.6"]),
  wrong: (p) => stepValues(p, ["6.4", "6.4"]),
};

/** manip: right {"stop":2}, wrong {"stop":0}. Stop 0 is where the slider
 *  starts, so it takes a move away and back (see `slideTo`). */
const manip: Pair = {
  right: (p) => slideTo(id(p, "quiz-v2-manip-slider"), 2),
  wrong: (p) => slideTo(id(p, "quiz-v2-manip-slider"), 0),
};

/** predict: right {"selected":0}, wrong {"selected":1}. */
const predict: Pair = {
  right: (p) => pick(p, "quiz-v2-predict-options-option-0"),
  wrong: (p) => pick(p, "quiz-v2-predict-options-option-1"),
};

/** build: right {"sequence":[0,1,2]}, wrong {"sequence":[4,1,3]}; the blocks
 *  are clicked in that order. */
const build: Pair = {
  right: (p) => clicks(p, ["quiz-v2-block-0", "quiz-v2-block-1", "quiz-v2-block-2"]),
  wrong: (p) => clicks(p, ["quiz-v2-block-4", "quiz-v2-block-1", "quiz-v2-block-3"]),
};

/** The one table: every type's two answers. */
export const DRIVERS: Record<QuizV2TypeKey, Pair> = {
  mc, tf, fill, short, explain, connect, compare, flaw, dialogue, label, sequence,
  sketch, sort, highlight, position, calc, manip, predict, build, data, scenario,
  why, case: caseType, passage, design, steps,
};

/** Answer the question on screen as `type`, `right` or `wrong`. */
export async function answerQuestion(page: Page, type: QuizV2TypeKey, verdict: Verdict): Promise<void> {
  await DRIVERS[type][verdict](page);
}
