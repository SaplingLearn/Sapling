// @vitest-environment jsdom
/**
 * The contract every question type meets, checked for all twenty-six.
 *
 * A type is drawn inside one card under the question's heading, and the
 * owner's rule is that every type looks like it belongs on the same screen.
 * The parts of that rule a test can hold:
 *
 * - one root, the shared one, with nothing of its own around it;
 * - no card inside the card, no native `<select>`, and none of the quiz's
 *   retired colour tokens, arbitrary sizes or opacity fades in a class;
 * - nothing of the key on screen until the verdict is final;
 * - the right answer on screen, once, when it is final and the student did
 *   not get it.
 *
 * The payloads, keys and answers are the backend's own fixtures
 * (`backend/tests/quiz_v2_fixtures.py`), copied to
 * `houseContract.fixtures.json` with the fields no renderer reads (concept,
 * source, hints) left out. They are what the graders are tested on, so a
 * renderer that draws them is drawing what a student is served.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { fieldClass } from "@/components/ui";
import { FIELD_CLASS } from "@/components/learn/loopShared";
import { SELECT_CARD, SELECT_OPTION, SELECT_TRIGGER } from "@/components/CustomSelect";

import FIXTURES from "./houseContract.fixtures.json";
import { RENDERERS, rendererFor } from "./index";
import { ROOT } from "./shared";
import { DataQuestion, dataAnswered } from "./TypeB";
import { McQuestion, SELECT_ALL } from "./TypeA";
import { SEQUENCE_HOW, SequenceQuestion } from "./TypeD";
import type { TypeProps } from "./contract";

afterEach(() => cleanup());

type Fixture = {
  payload: Record<string, unknown>;
  key: Record<string, unknown>;
  right: Record<string, unknown>;
  wrong: Record<string, unknown>;
};

const ITEMS = FIXTURES.items as unknown as Record<string, Fixture>;
const VARIANTS = FIXTURES.variants as unknown as Record<string, Fixture & { type: string }>;

/** Registry order (`types/index.ts`). */
const TYPES = [
  "mc", "tf", "fill", "short",
  "data", "passage", "design", "scenario", "why", "case",
  "explain", "flaw", "connect", "compare", "dialogue",
  "sequence", "sort", "highlight", "label", "position", "sketch",
  "calc", "steps", "manip", "predict", "build",
];

/** Every type, and every variant that is drawn differently, as one list. */
const CASES: { name: string; type: string; fixture: Fixture }[] = [
  ...TYPES.map((type) => ({ name: type, type, fixture: ITEMS[type] })),
  ...Object.entries(VARIANTS).map(([name, fixture]) => ({ name, type: fixture.type, fixture })),
];

type Result = NonNullable<TypeProps["result"]>;

const STATES: { name: string; props: (f: Fixture) => Partial<TypeProps> }[] = [
  { name: "unanswered", props: () => ({ draft: null }) },
  { name: "answered", props: (f) => ({ draft: f.right }) },
  { name: "checking", props: (f) => ({ draft: f.wrong, locked: true }) },
  {
    name: "final, right",
    props: (f) => ({ draft: f.right, locked: true, result: { outcome: "correct", key: f.key } as Result }),
  },
  {
    name: "final, wrong",
    props: (f) => ({ draft: f.wrong, locked: true, result: { outcome: "wrong", key: f.key } as Result }),
  },
  {
    name: "final, partly right",
    props: (f) => ({ draft: f.wrong, locked: true, result: { outcome: "partial", key: f.key } as Result }),
  },
];

function draw(type: string, fixture: Fixture, props: Partial<TypeProps>) {
  const { Component } = rendererFor(type);
  return render(<Component payload={fixture.payload} draft={null} onDraft={vi.fn()} {...props} />);
}

it("has a fixture for each of the twenty-six", () => {
  expect([...TYPES].sort()).toEqual(Object.keys(RENDERERS).sort());
  for (const type of TYPES) expect(ITEMS[type], type).toBeDefined();
});

// ── 1. one root ─────────────────────────────────────────────────────────────

it("draws every type, in every state, in the one shared root", () => {
  for (const { name, type, fixture } of CASES) {
    for (const state of STATES) {
      const { container } = draw(type, fixture, state.props(fixture));
      const where = `${name}, ${state.name}`;
      expect(container.children, where).toHaveLength(1);
      // Exactly the shared recipe: no margin, padding, width or gap of its own.
      expect(container.firstElementChild?.className, where).toBe(ROOT);
      cleanup();
    }
  }
});

// ── 2. the house's parts, and none of the quiz's own ────────────────────────

/** Classes a type must not carry: a card inside the card, a shadow, a
 *  retired quiz-only token, an arbitrary px/%/rem size, an opacity fade, or
 *  a viewport breakpoint (the card's width is not the viewport's). */
const FORBIDDEN = [
  /(^|\s)card(\s|$)/,
  /(^|[\s:])shadow-/,
  /quiz-(right|wrong|part)/,
  /--raise|--quiz-/,
  /\[-?[\d.]+(px|%|rem|em|ch)\]/,
  /(^|[\s:])opacity-/,
  /(^|\s)(sm|md|lg|xl|2xl):/,
];

/** The house's own recipes, which a type wears as they are: what is in them
 *  is the house's to decide, and is not held against the type. */
const HOUSE = new Set(
  [fieldClass, FIELD_CLASS, SELECT_TRIGGER, SELECT_CARD, SELECT_OPTION].join(" ").split(/\s+/),
);

it("uses no nested card, native select, quiz-only token, arbitrary size or fade", () => {
  for (const { name, type, fixture } of CASES) {
    for (const state of STATES) {
      const { container } = draw(type, fixture, state.props(fixture));
      const where = `${name}, ${state.name}`;
      expect(container.querySelector("select"), where).toBeNull();
      // The house select draws its own button; everything else is the type's.
      for (const el of container.querySelectorAll('[class]:not([aria-haspopup="listbox"], [aria-haspopup="listbox"] *)')) {
        const classes = (el.getAttribute("class") ?? "")
          .split(/\s+/)
          .filter((token) => !HOUSE.has(token))
          .join(" ");
        for (const pattern of FORBIDDEN) {
          expect(pattern.test(classes), `${where}: "${classes}" matches ${pattern}`).toBe(false);
        }
      }
      cleanup();
    }
  }
});

it("never repeats the question's own prompt inside the type", () => {
  // The card prints the prompt as its heading. A type that prints it again
  // says everything twice.
  for (const { name, type, fixture } of CASES) {
    const { container } = draw(type, fixture, { draft: null });
    const prompt = String(fixture.payload.prompt ?? "");
    expect(prompt.length, name).toBeGreaterThan(5);
    expect(container.textContent ?? "", name).not.toContain(prompt);
    cleanup();
  }
});

// ── 3. nothing of the key before the verdict is final ───────────────────────

/** The testids a reveal is drawn under. */
const REVEAL = /-(answer|model|ghost|reveal|result|rubric)$/;

function reveals(container: HTMLElement): string[] {
  // A group of choices is not a reveal, whatever it is called
  // (`quiz-v2-why-answer` is the "which answer" group).
  return [...container.querySelectorAll('[data-testid]:not([role="radiogroup"], [role="group"])')]
    .map((el) => el.getAttribute("data-testid") ?? "")
    .filter((id) => REVEAL.test(id));
}

it("shows no mark and no right answer while checking, or on a try-again", () => {
  for (const { name, type, fixture } of CASES) {
    const { container } = draw(type, fixture, { draft: fixture.wrong, locked: true });
    expect(reveals(container), name).toEqual([]);
    expect(within(container).queryAllByRole("img", { name: /^(Correct|Incorrect|Partly right)$/ }), name).toEqual([]);
    expect(container.querySelector(".answer-option--correct, .answer-option--chosen-wrong"), name).toBeNull();
    cleanup();
  }
});

// ── 4. the right answer, once, when the verdict is final ────────────────────

/**
 * Where each type shows its key once the student did not get it: on the
 * house answer row for a choice, in the one shared reveal box otherwise.
 */
const SHOWS_KEY: Record<string, { row?: boolean; box?: string[] }> = {
  mc: { row: true },
  tf: { row: true },
  fill: { box: ["quiz-v2-fill-answer"] },
  short: { box: ["quiz-v2-short-model"] },
  data: { row: true },
  passage: { row: true, box: ["quiz-v2-evidence-1-answer"] },
  design: { row: true },
  scenario: { box: ["quiz-v2-scenario-model"] },
  why: { row: true },
  case: { row: true, box: ["quiz-v2-case-part-1-model"] },
  explain: { box: ["quiz-v2-explain-model"] },
  flaw: { row: true, box: ["quiz-v2-flaw-model"] },
  connect: { box: ["quiz-v2-connect-answer"] },
  compare: { box: ["quiz-v2-compare-answer"] },
  dialogue: { box: ["quiz-v2-dialogue-model"] },
  sequence: { box: ["quiz-v2-sequence-answer"] },
  sort: { box: ["quiz-v2-sort-answer"] },
  highlight: { box: ["quiz-v2-highlight-answer"] },
  label: { box: ["quiz-v2-label-answer"] },
  position: { box: ["quiz-v2-position-answer"] },
  sketch: { box: ["quiz-v2-sketch-answer"] },
  calc: { box: ["quiz-v2-calc-answer"] },
  steps: { box: ["quiz-v2-steps-answer"] },
  manip: { box: ["quiz-v2-manip-result"] },
  predict: { row: true, box: ["quiz-v2-predict-reveal"] },
  build: { box: ["quiz-v2-build-ghost"] },
};

it("shows the right answer in place for every type once the verdict is final", () => {
  for (const { name, type, fixture } of CASES) {
    const { container } = draw(type, fixture, {
      draft: fixture.wrong,
      locked: true,
      result: { outcome: "wrong", key: fixture.key },
    });
    const shows = SHOWS_KEY[type];
    expect(shows, name).toBeDefined();
    if (shows.row) {
      expect(container.querySelector(".answer-option--correct"), `${name}: the right row`).not.toBeNull();
    }
    for (const testid of shows.box ?? []) {
      const box = within(container).getByTestId(testid);
      expect((box.textContent ?? "").trim().length, `${name}: ${testid}`).toBeGreaterThan(3);
    }
    cleanup();
  }
});

it("does not list the right answer again under a right answer", () => {
  // A right answer is its own reveal. What stays is what adds something:
  // the outcome of a setting, what a prediction led to, the rubric.
  // (And the sketch's model curve, which is what the line was marked
  // against, drawn on the graph rather than listed.)
  const STILL_SHOWN = /-(result|reveal|rubric)$|^quiz-v2-sketch-model$/;
  for (const { name, type, fixture } of CASES) {
    const { container } = draw(type, fixture, {
      draft: fixture.right,
      locked: true,
      result: { outcome: "correct", key: fixture.key },
    });
    expect(reveals(container).filter((id) => !STILL_SHOWN.test(id)), name).toEqual([]);
    expect(within(container).queryAllByRole("img", { name: "Incorrect" }), name).toEqual([]);
    cleanup();
  }
});

it("says a verdict in words as well as colour", () => {
  // Every mark is an image named for what it means; none is a bare tint.
  for (const { name, type, fixture } of CASES) {
    const { container } = draw(type, fixture, {
      draft: fixture.wrong,
      locked: true,
      result: { outcome: "wrong", key: fixture.key },
    });
    const named = within(container).queryAllByRole("img", { name: /Correct|Incorrect|Partly right/ });
    const rows = container.querySelectorAll(".answer-option--correct, .answer-option--chosen-wrong");
    expect(named.length + rows.length, name).toBeGreaterThan(0);
    cleanup();
  }
});

// ── data: both forms ────────────────────────────────────────────────────────

const DATA_PARTS = {
  chart: ITEMS.data.payload.chart,
  parts: [
    { prompt: "Which treatment stalls cells before anaphase?", options: ["Drug X", "Control", "Neither"] },
    { prompt: "Which stage do the stalled cells collect in?", options: ["Metaphase", "Anaphase"] },
  ],
};

it("asks a one-question data item as a single choice, and sends `selected`", () => {
  const onDraft = vi.fn();
  render(<DataQuestion payload={ITEMS.data.payload} draft={null} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-chart")).toBeInTheDocument();
  expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
  fireEvent.click(screen.getByTestId("quiz-v2-data-options-option-1"));
  expect(onDraft).toHaveBeenCalledWith({ selected: 1 });
  expect(dataAnswered({ selected: 1 }, ITEMS.data.payload)).toBe(true);
});

it("draws a control for every part of a parts-form data item", () => {
  // The backend serves options OR parts (`types/data.py`). The parts form
  // used to draw the chart and nothing under it, so Check never lit.
  const onDraft = vi.fn();
  render(<DataQuestion payload={DATA_PARTS} draft={null} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-chart")).toBeInTheDocument();
  expect(screen.getAllByRole("radiogroup")).toHaveLength(2);
  expect(screen.getByText("Which stage do the stalled cells collect in?")).toBeInTheDocument();
  expect(screen.getByText("Part A")).toBeInTheDocument();
  expect(screen.getByText("Part B")).toBeInTheDocument();
  // The server's `Answer.parts`: part index to option index.
  fireEvent.click(screen.getByTestId("quiz-v2-data-part-1-option-0"));
  expect(onDraft).toHaveBeenCalledWith({ parts: { "1": 0 } });
});

it("keeps the other parts when one is answered, and lights Check only when all are", () => {
  const onDraft = vi.fn();
  render(<DataQuestion payload={DATA_PARTS} draft={{ parts: { "1": 0 } }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-data-part-0-option-2"));
  expect(onDraft).toHaveBeenCalledWith({ parts: { "0": 2, "1": 0 } });
  expect(dataAnswered({ parts: { "1": 0 } }, DATA_PARTS)).toBe(false);
  expect(dataAnswered({ parts: { "0": 2, "1": 0 } }, DATA_PARTS)).toBe(true);
  // A `selected` is not an answer to a parts-form item.
  expect(dataAnswered({ selected: 0 }, DATA_PARTS)).toBe(false);
});

it("marks each data part against its own key once final", () => {
  render(
    <DataQuestion
      payload={DATA_PARTS}
      draft={{ parts: { "0": 1, "1": 0 } }}
      onDraft={vi.fn()}
      locked
      // The key's own shape: one option index per part.
      result={{ outcome: "partial", key: { parts: [0, 0] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-data-part-0-option-1")).toHaveClass("answer-option--chosen-wrong");
  expect(screen.getByTestId("quiz-v2-data-part-0-option-0")).toHaveClass("answer-option--correct");
  expect(screen.getByTestId("quiz-v2-data-part-1-option-0")).toHaveClass("answer-option--correct");
});

it("marks the single data choice against the key once final", () => {
  render(
    <DataQuestion
      payload={ITEMS.data.payload}
      draft={ITEMS.data.wrong}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: ITEMS.data.key }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-data-options-option-1")).toHaveClass("answer-option--chosen-wrong");
  expect(screen.getByTestId("quiz-v2-data-options-option-0")).toHaveClass("answer-option--correct");
});

// ── mc: select all that apply ───────────────────────────────────────────────

const MULTI = VARIANTS["mc.multi"];

it("reads a multi-select as checkboxes, and says so once", () => {
  render(<McQuestion payload={MULTI.payload} draft={null} onDraft={vi.fn()} />);
  expect(screen.getAllByText(SELECT_ALL)).toHaveLength(1);
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
  expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  // The group is named by that one line, not by a second copy of it.
  expect(screen.getByRole("group")).toHaveAccessibleName(SELECT_ALL);
});

it("draws the line only when the prompt has not already said it, and names the group either way", () => {
  // The fixture's prompt ends "Select all that apply.", as the writer's
  // does: the line under it was the same sentence a second time.
  expect(String(MULTI.payload.prompt).toLowerCase()).toContain("select all that apply");
  const { unmount } = render(<McQuestion payload={MULTI.payload} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-mc-multi")).toHaveClass("sr-only");
  expect(screen.getByRole("group")).toHaveAccessibleName(SELECT_ALL);
  unmount();

  for (const prompt of ["Which of these happen during meiosis I?", undefined]) {
    const shown = render(<McQuestion payload={{ ...MULTI.payload, prompt }} draft={null} onDraft={vi.fn()} />);
    expect(screen.getByTestId("quiz-v2-mc-multi")).not.toHaveClass("sr-only");
    expect(screen.getByRole("group")).toHaveAccessibleName(SELECT_ALL);
    shown.unmount();
  }

  // Whatever the case or the spacing.
  render(
    <McQuestion
      payload={{ ...MULTI.payload, prompt: "Which happen in meiosis I? (SELECT  ALL THAT APPLY)" }}
      draft={null}
      onDraft={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-mc-multi")).toHaveClass("sr-only");
});

it("does not say it on a single-select, which stays a radiogroup", () => {
  render(<McQuestion payload={ITEMS.mc.payload} draft={null} onDraft={vi.fn()} />);
  expect(screen.queryByText(SELECT_ALL)).toBeNull();
  expect(screen.getByRole("radiogroup")).toBeInTheDocument();
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
});

it("ticks and unticks, keeping every other tick", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MULTI.payload} draft={{ selected: [0] }} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByTestId("quiz-v2-option-2"));
  expect(onDraft).toHaveBeenLastCalledWith({ selected: [0, 2] });
  fireEvent.click(screen.getByTestId("quiz-v2-option-0"));
  expect(onDraft).toHaveBeenLastCalledWith({ selected: [] });
});

it("reveals a multi-select: what was right and picked, right and missed, and wrongly picked", () => {
  render(
    <McQuestion
      payload={MULTI.payload}
      // Picked A (right) and B (wrong); missed C (right).
      draft={{ selected: [0, 1] }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "partial", key: MULTI.key }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-option-0")).toHaveAccessibleName(/correct, you picked it/);
  expect(screen.getByTestId("quiz-v2-option-0")).toHaveTextContent("Picked");
  expect(screen.getByTestId("quiz-v2-option-1")).toHaveClass("answer-option--chosen-wrong");
  expect(screen.getByTestId("quiz-v2-option-1")).toHaveAccessibleName(/your pick, incorrect/);
  expect(screen.getByTestId("quiz-v2-option-2")).toHaveClass("answer-option--correct");
  expect(screen.getByTestId("quiz-v2-option-2")).toHaveAccessibleName(/correct, you missed it/);
  expect(screen.getByTestId("quiz-v2-option-2")).toHaveTextContent("Missed");
  // An option that is neither right nor picked says nothing.
  expect(screen.getByTestId("quiz-v2-option-3")).toHaveClass("answer-option--muted");
  expect(screen.getByTestId("quiz-v2-option-3")).toHaveAccessibleName("D. Four haploid cells form");
  expect(screen.getByTestId("quiz-v2-option-3")).toHaveAttribute("aria-checked", "false");
});

// ── sequence: a time order and a ranking ────────────────────────────────────

it("tells a ranking apart from a time order in its instruction", () => {
  const { unmount } = render(<SequenceQuestion payload={ITEMS.sequence.payload} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sequence-how")).toHaveTextContent(SEQUENCE_HOW.time);
  expect(screen.getByTestId("quiz-v2-sequence-how")).toHaveTextContent("the order they happen");
  unmount();

  render(<SequenceQuestion payload={VARIANTS["sequence.rank"].payload} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sequence-how")).toHaveTextContent(SEQUENCE_HOW.rank);
  expect(screen.getByTestId("quiz-v2-sequence-how")).toHaveTextContent("Rank these");
  expect(screen.getByTestId("quiz-v2-sequence-how")).not.toHaveTextContent("happen");
});

it("asks a ranking for an order and nothing else", () => {
  // `types/sequence.py` has no reason field, so there is no box to write one in.
  const { container } = render(
    <SequenceQuestion payload={VARIANTS["sequence.rank"].payload} draft={null} onDraft={vi.fn()} />,
  );
  expect(container.querySelector("textarea, input")).toBeNull();
  expect(container.textContent).not.toMatch(/why/i);
});

// ── an unknown type ─────────────────────────────────────────────────────────

it("falls back to a written answer for a type it does not know, and says so once in development", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(rendererFor("hologram").type).toBe("short");
    expect(rendererFor("hologram").type).toBe("short");
    const mine = warn.mock.calls.filter(([message]) => String(message).includes('"hologram"'));
    expect(mine).toHaveLength(1);
    expect(String(mine[0][0])).toMatch(/No renderer for question type/);
    // A type that has a renderer is never reported.
    rendererFor("mc");
    expect(warn.mock.calls.filter(([message]) => String(message).includes('"mc"'))).toHaveLength(0);
  } finally {
    warn.mockRestore();
  }
});

it("does not log in production", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("NODE_ENV", "production");
  try {
    expect(rendererFor("hologram-two").type).toBe("short");
    expect(warn).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    warn.mockRestore();
  }
});
