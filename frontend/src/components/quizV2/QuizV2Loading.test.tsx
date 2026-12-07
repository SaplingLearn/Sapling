// @vitest-environment jsdom
/**
 * Building your quiz, and what a finished session adds up to
 * (Phase 3 steps 13 and 14; spec §6.1, §9.5).
 *
 * The loading screen's one hard rule is that it must never claim a step
 * that has not happened. Progress driven by a timer rather than by the
 * server's frames is how a stall becomes a lie — the bar reaches the end,
 * the student waits, and nothing has actually finished.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";
import {
  DEFAULT_TIPS,
  QuizV2Loading,
  STEPS,
  TIP_FADE_MS,
  TIP_MS,
  progressOf,
  stepIndex,
  stepStates,
} from "./QuizV2Loading";
import { QuizV2Summary } from "./QuizV2Summary";
import type { QuizV2Item, QuizV2Session } from "@/lib/quizV2/types";

// prefers-reduced-motion, as framer-motion reports it.
const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("framer-motion", async (orig) => ({
  ...(await orig<typeof import("framer-motion")>()),
  useReducedMotion: () => reduced.value,
}));

afterEach(() => cleanup());

// ── the loading screen (§6.1; Quiz Simulation.dc.html:146-181) ──────────────

const STATES = (_step: string | null) =>
  STEPS.map((x) => {
    const row = screen.getByTestId(`quiz-v2-step-${x.key}`);
    return row.getAttribute("data-state");
  });

it("knows the four steps in order", () => {
  expect(STEPS.map((s) => s.key)).toEqual([
    "read",
    "concepts",
    "write",
    "check",
  ]);
});

it("shows no progress before the first frame", () => {
  // The session exists but nothing has been done yet, and the bar must not
  // imply otherwise.
  expect(progressOf(null)).toBe(0);
  expect(stepIndex(null)).toBe(-1);
});

it("counts only the steps before the latest as done", () => {
  // A frame that has arrived is the step being worked on.
  expect(progressOf("read")).toBe(0);
  expect(progressOf("concepts")).toBe(0.25);
  expect(progressOf("write")).toBe(0.5);
  expect(progressOf("check")).toBe(1);
});

it("moves within the writing step by the count the server sends", () => {
  expect(progressOf("write", "3 of 12")).toBeCloseTo(0.5 + 3 / 12 / 4);
  expect(progressOf("write", "12 of 12")).toBe(0.75);
  expect(progressOf("write", "0 of 12")).toBe(0.5);
  // Writing over: the count has become a total.
  expect(progressOf("write", "12 questions")).toBe(0.75);
  // A count past the total is clamped, never beyond the step's quarter.
  expect(progressOf("write", "14 of 12")).toBe(0.75);
  expect(progressOf("write", "1 of 0")).toBe(0.5);
});

it("only ever goes up through the whole sequence", () => {
  const frames: [string | null, string?][] = [
    [null],
    ["read"],
    ["read", "38 slides"],
    ["concepts"],
    ["concepts", "9 concepts"],
    ["write"],
    ["write", "1 of 12"],
    ["write", "3 of 12"],
    ["write", "11 of 12"],
    ["write", "12 of 12"],
    ["write", "12 questions"],
    ["check", "All verified"],
    ["check", "10 verified, 2 replaced"],
  ];
  const values = frames.map(([step, detail]) => progressOf(step, detail));
  values.forEach((v, i) => {
    if (i > 0) expect(v).toBeGreaterThanOrEqual(values[i - 1]);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  });
  expect(values[values.length - 1]).toBe(1);
});

it("ignores a step key it does not know rather than jumping", () => {
  expect(progressOf("nonsense")).toBe(0);
});

it("names each kind of frame's rows as done, current or pending", () => {
  expect(stepStates(null)).toEqual([
    "current",
    "pending",
    "pending",
    "pending",
  ]);
  expect(stepStates("read")).toEqual([
    "current",
    "pending",
    "pending",
    "pending",
  ]);
  expect(stepStates("concepts")).toEqual([
    "done",
    "current",
    "pending",
    "pending",
  ]);
  expect(stepStates("write")).toEqual(["done", "done", "current", "pending"]);
  // The check frame is the last: everything is done, nothing is current.
  expect(stepStates("check")).toEqual(["done", "done", "done", "done"]);
});

it("draws those states on the rows, with the prototype's three marks", () => {
  render(<QuizV2Loading step="write" detail="3 of 12" rotateTips={false} />);
  expect(STATES("write")).toEqual(["done", "done", "current", "pending"]);
  expect(screen.getByTestId("quiz-v2-step-write")).toHaveAttribute(
    "aria-current",
    "step",
  );
  expect(screen.getByTestId("quiz-v2-step-read")).toHaveAttribute(
    "data-done",
    "true",
  );
  expect(screen.getByTestId("quiz-v2-step-write")).not.toHaveAttribute(
    "data-done",
  );
  expect(screen.getAllByTestId("quiz-v2-step-mark-done")).toHaveLength(2);
  expect(screen.getAllByTestId("quiz-v2-step-mark-current")).toHaveLength(1);
  expect(screen.getAllByTestId("quiz-v2-step-mark-pending")).toHaveLength(1);
  // The current row is heavier, a pending one is dimmed (Sim:1396).
  expect(twStyle(screen.getByTestId("quiz-v2-step-write")).opacity).toBe("");
  expect(
    screen.getByTestId("quiz-v2-step-write").children[1].className,
  ).toContain("font-semibold");
  expect(twStyle(screen.getByTestId("quiz-v2-step-check")).opacity).toBe("0.5");
});

it("shows the running count while writing, then the total, then the verdict", () => {
  const { rerender } = render(
    <QuizV2Loading step="write" detail="3 of 12" rotateTips={false} />,
  );
  expect(screen.getByTestId("quiz-v2-step-detail-write")).toHaveTextContent(
    "3 of 12",
  );
  expect(screen.getByTestId("quiz-v2-loading-bar")).toHaveStyle({
    width: "56%",
  });
  rerender(
    <QuizV2Loading step="write" detail="12 questions" rotateTips={false} />,
  );
  expect(screen.getByTestId("quiz-v2-step-detail-write")).toHaveTextContent(
    "12 questions",
  );
  expect(screen.getByTestId("quiz-v2-step-check")).toHaveAttribute(
    "data-state",
    "pending",
  );
  rerender(
    <QuizV2Loading
      step="check"
      detail="10 verified, 2 replaced"
      rotateTips={false}
    />,
  );
  expect(screen.getByTestId("quiz-v2-step-detail-check")).toHaveTextContent(
    "10 verified, 2 replaced",
  );
  expect(screen.getByTestId("quiz-v2-step-detail-write")).toBeEmptyDOMElement();
  expect(screen.getByTestId("quiz-v2-loading-bar")).toHaveStyle({
    width: "100%",
  });
});

it("says the prototype's own words", () => {
  const { rerender } = render(
    <QuizV2Loading
      step="concepts"
      source="From Lectures 6 and 7"
      rotateTips={false}
    />,
  );
  expect(screen.getByTestId("quiz-v2-loading-title")).toHaveTextContent(
    "Building your quiz",
  );
  expect(screen.getByTestId("quiz-v2-loading-source")).toHaveTextContent(
    "From Lectures 6 and 7",
  );
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent(
    "Finding key concepts…",
  );
  expect(screen.getByTestId("quiz-v2-step-read")).toHaveTextContent(
    "Reading Lectures 6 and 7",
  );
  expect(screen.getByTestId("quiz-v2-step-write")).toHaveTextContent(
    "Writing questions",
  );
  expect(screen.getByTestId("quiz-v2-step-check")).toHaveTextContent(
    "Checking answers",
  );
  rerender(<QuizV2Loading step="check" rotateTips={false} />);
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent(
    "Ready. Starting your quiz…",
  );
  // No source: the generic reading label.
  expect(screen.getByTestId("quiz-v2-step-read")).toHaveTextContent(
    "Reading slides and notes",
  );
});

it("reads the same when the next question is the one being written", () => {
  render(
    <QuizV2Loading
      step="write"
      detail="5 of 12"
      waiting="next"
      rotateTips={false}
    />,
  );
  expect(screen.getByTestId("quiz-v2-loading")).toHaveAttribute(
    "data-waiting",
    "next",
  );
  expect(screen.getByTestId("quiz-v2-loading-title")).toHaveTextContent(
    "Building your quiz",
  );
  cleanup();
  render(<QuizV2Loading step="read" rotateTips={false} />);
  expect(screen.getByTestId("quiz-v2-loading")).toHaveAttribute(
    "data-waiting",
    "first",
  );
});

it("tells assistive tech it is working and how far along", () => {
  render(<QuizV2Loading step="write" rotateTips={false} />);
  expect(screen.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  expect(screen.getByTestId("quiz-v2-loading-pct")).toHaveTextContent("50%");
  expect(screen.getByRole("status")).toBeInTheDocument();
});

it("has the measured sizes of the prototype's frame", () => {
  // loading-step-1.json: 560 wide, 40/500 title, 12px bar, 17px step rows
  // 28px marks, 76px tip; the header is the approved 60 (takeover §4).
  render(
    <QuizV2Loading
      step="concepts"
      courseLabel="BIO 201"
      title="Meiosis"
      source="From Lectures 6 and 7"
      rotateTips={false}
    />,
  );
  const card = twStyle(screen.getByTestId("quiz-v2-loading-card"));
  expect(card.width).toBe("560px");
  expect(card.gap).toBe("32px");
  expect(twStyle(screen.getByTestId("quiz-v2-loading-header")).height).toBe(
    "60px",
  );
  const title = twStyle(screen.getByTestId("quiz-v2-loading-title"));
  expect(title.fontSize).toBe("40px");
  expect(title.fontWeight).toBe("500");
  expect(
    twStyle(screen.getByTestId("quiz-v2-loading-bar").parentElement!).height,
  ).toBe("12px");
  const row = screen.getByTestId("quiz-v2-step-read");
  expect(twStyle(row).gap).toBe("16px");
  expect(twStyle(row).paddingTop).toBe("16px");
  expect(twStyle(row.children[1]).fontSize).toBe("17px");
  expect(
    twStyle(screen.getByTestId("quiz-v2-step-mark-done").parentElement!).width,
  ).toBe("28px");
  expect(twStyle(screen.getByTestId("quiz-v2-step-mark-current")).width).toBe(
    "24px",
  );
  expect(
    twStyle(screen.getAllByTestId("quiz-v2-step-mark-pending")[0]).width,
  ).toBe("22px");
  expect(twStyle(screen.getByTestId("quiz-v2-tip")).minHeight).toBe("76px");
  expect(twStyle(screen.getByTestId("quiz-v2-tip-text")).fontSize).toBe("15px");
});

it("shows the header's course and title, and a way out", () => {
  const onLeave = vi.fn();
  render(
    <QuizV2Loading
      step="read"
      courseLabel="BIO 201"
      title="Meiosis"
      onLeave={onLeave}
      rotateTips={false}
    />,
  );
  const header = screen.getByTestId("quiz-v2-loading-header");
  expect(header).toHaveTextContent("BIO 201");
  expect(header).toHaveTextContent("Meiosis");
  fireEvent.click(screen.getByTestId("quiz-v2-loading-leave"));
  expect(onLeave).toHaveBeenCalled();
});

// ── the tips ────────────────────────────────────────────────────────────────

it("uses the generic tips when the server sent none", () => {
  render(<QuizV2Loading step="read" rotateTips={false} />);
  expect(DEFAULT_TIPS.length).toBeGreaterThan(0);
  expect(screen.getByTestId("quiz-v2-tip-text")).toHaveTextContent(
    DEFAULT_TIPS[0].text,
  );
  expect(screen.getByTestId("quiz-v2-tip")).toHaveTextContent(
    `Tip · ${DEFAULT_TIPS[0].tag}`,
  );
  expect(screen.getByTestId("quiz-v2-tip").getAttribute("role")).toBe("note");
});

it("puts the server's tips first", () => {
  render(
    <QuizV2Loading
      step="read"
      tips={[{ tag: "BIO 201", text: "Count chromosomes at every stage." }]}
      rotateTips={false}
    />,
  );
  expect(screen.getByTestId("quiz-v2-tip")).toHaveTextContent("Tip · BIO 201");
  expect(screen.getByTestId("quiz-v2-tip-text")).toHaveTextContent(
    "Count chromosomes",
  );
});

it("does not say 'Tip · Tip' for an untagged server tip", () => {
  render(
    <QuizV2Loading
      step="read"
      tips={[{ tag: "Tip", text: "Sleep." }]}
      rotateTips={false}
    />,
  );
  expect(
    screen.getByTestId("quiz-v2-tip-body").firstElementChild,
  ).toHaveTextContent(/^Tip$/);
});

it("holds a tip three seconds, fades it for 250ms, then swaps", () => {
  vi.useFakeTimers();
  try {
    render(
      <QuizV2Loading
        step="read"
        tips={[
          { tag: "A", text: "first" },
          { tag: "B", text: "second" },
        ]}
      />,
    );
    expect(TIP_MS).toBe(3000);
    expect(TIP_FADE_MS).toBe(250);
    const text = () => screen.getByTestId("quiz-v2-tip-text").textContent;
    act(() => void vi.advanceTimersByTime(2999));
    expect(text()).toBe("first");
    act(() => void vi.advanceTimersByTime(1));
    expect(text()).toBe("first");
    expect(screen.getByTestId("quiz-v2-tip-body").className).toContain(
      "opacity-0",
    );
    act(() => void vi.advanceTimersByTime(250));
    expect(text()).toBe("second");
    expect(screen.getByTestId("quiz-v2-tip-body").className).not.toContain(
      "opacity-0",
    );
    act(() => void vi.advanceTimersByTime(3250));
    expect(text()).toBe(DEFAULT_TIPS[0].text);
  } finally {
    vi.useRealTimers();
  }
});

it("does not rotate when rotation is off", () => {
  vi.useFakeTimers();
  try {
    render(<QuizV2Loading step="read" rotateTips={false} />);
    act(() => void vi.advanceTimersByTime(20000));
    expect(screen.getByTestId("quiz-v2-tip-text")).toHaveTextContent(
      DEFAULT_TIPS[0].text,
    );
  } finally {
    vi.useRealTimers();
  }
});

it("holds still under prefers-reduced-motion: no rotation, no entrance, no spin", () => {
  reduced.value = true;
  vi.useFakeTimers();
  try {
    render(<QuizV2Loading step="write" detail="3 of 12" />);
    act(() => void vi.advanceTimersByTime(20000));
    expect(screen.getByTestId("quiz-v2-tip-text")).toHaveTextContent(
      DEFAULT_TIPS[0].text,
    );
    expect(screen.getByTestId("quiz-v2-loading-card").className).not.toMatch(
      /up/i,
    );
    expect(
      screen.getByTestId("quiz-v2-step-mark-current").className,
    ).not.toMatch(/spin/i);
    expect(screen.getByTestId("quiz-v2-loading-bar").className).not.toContain(
      "transition",
    );
  } finally {
    vi.useRealTimers();
    reduced.value = false;
  }
});

// ── the summary (§9.5) ──────────────────────────────────────────────────────

const SESSION = {
  id: "qs_1",
  elapsed_ms: 2292000,
  budget_ms: 2700000,
  xp_delta: 186,
} as unknown as QuizV2Session;

function answered(id: string, outcome: string, credit: number): QuizV2Item {
  return {
    id,
    responses: [
      {
        id: `r-${id}`,
        item_id: id,
        round: "main",
        attempt: 1,
        outcome,
        credit,
        hints_used: 1,
        time_ms: 30000,
        grader: "deterministic",
        wager: "fairly",
      },
    ],
  } as unknown as QuizV2Item;
}

const ITEMS = [
  answered("i1", "correct", 1),
  answered("i2", "partial", 0.5),
  answered("i3", "wrong", 0),
];

it("leads with the score and the marks", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const score = screen.getByTestId("quiz-v2-summary-score");
  expect(score).toHaveTextContent("50%");
  expect(score).toHaveTextContent("1.5 of 3 marks");
});

it("shows partial marks honestly rather than rounding them away", () => {
  // "2 of 3" when the truth is 1.5 is a number a student can disprove by
  // adding up their own feedback cards.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-summary-score")).not.toHaveTextContent(
    "2 of 3",
  );
});

it("draws a square per question, and says what each one means", () => {
  // Reading twelve squares is faster than reading twelve rows, and the
  // shape of the run is the thing a student wants — but a colour alone
  // says nothing to a screen reader, so each one is labelled.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-squares").children).toHaveLength(3);
  expect(screen.getByTestId("quiz-v2-square-1")).toHaveAccessibleName(
    /Question 1: \w/,
  );
});

it("reports the time against the budget", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-summary-time")).toHaveTextContent("1:30");
  expect(screen.getByTestId("quiz-v2-summary-time")).toHaveTextContent(
    "of 45:00 suggested",
  );
});

it("reports hints and confidence together", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const hints = screen.getByTestId("quiz-v2-summary-hints");
  expect(hints).toHaveTextContent("3");
  expect(hints).toHaveTextContent("fairly sure");
});

it("hides XP when the flag is off", () => {
  // §9.4: absent, not zero.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.queryByTestId("quiz-v2-summary-xp")).toBeNull();
});

it("shows XP when it is on", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} xpEnabled />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("+186 XP");
});

it("shows the mastery meters the caller supplies", () => {
  // The learner model's numbers, never something the client computes.
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      mastery={[{ concept_id: "n1", name: "Meiosis", before: 0.5, after: 1 }]}
    />,
  );
  const row = screen.getByTestId("quiz-v2-summary-mastery-n1");
  expect(row).toHaveTextContent("Meiosis");
  expect(row).toHaveTextContent("100%");
});

it("says what the student learned", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      learned={[
        {
          name: "Meiosis",
          text: "You can now tell meiosis I from meiosis II.",
        },
      ]}
    />,
  );
  expect(screen.getByTestId("quiz-v2-learned")).toHaveTextContent(
    "meiosis I from meiosis II",
  );
});

it("offers the ways onward the handoff lists", () => {
  const onGraph = vi.fn();
  const onHub = vi.fn();
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      onGraph={onGraph}
      onStudyGuide={vi.fn()}
      onHub={onHub}
      onRetry={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-summary-retry")).toHaveTextContent(
    "Retry what you missed",
  );
  fireEvent.click(screen.getByTestId("quiz-v2-summary-graph"));
  expect(onGraph).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("quiz-v2-summary-hub"));
  expect(onHub).toHaveBeenCalled();
});

it("does not congratulate", () => {
  // A summary that says "Great job!" after 34 of 50 is talking past the
  // student. The numbers are the praise when they are good.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const text = screen.getByTestId("quiz-v2-summary").textContent ?? "";
  expect(text).not.toMatch(/great job|well done|awesome|amazing/i);
});

// ── the summary's next step (step 11b; §19.3.6) ─────────────────────────────

it("offers the exits the backend decided this result earns", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      handoffs={[
        {
          key: "tutor",
          label: "Learn Meiosis",
          href: "/learn?concept=n1",
          testId: "quiz-v2-summary-tutor-link",
        },
      ]}
    />,
  );
  const link = screen.getByTestId("quiz-v2-summary-tutor-link");
  expect(link).toHaveTextContent("Learn Meiosis");
  expect(link).toHaveAttribute("href", "/learn?concept=n1");
});

it("offers no next step when nothing became evidence", () => {
  // §19.3.6: sending a student to repair a concept the quiz did not
  // measure would be acting on a number we do not have. The backend sends
  // no exits, and the summary shows none rather than inventing one.
  render(<QuizV2Summary session={SESSION} items={ITEMS} handoffs={[]} />);
  expect(screen.queryByTestId("quiz-v2-summary-handoffs")).toBeNull();
});
