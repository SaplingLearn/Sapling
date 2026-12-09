// @vitest-environment jsdom
/**
 * Building your quiz (Phase 3 step 13; spec §6.1). What a finished quiz
 * adds up to is tested beside the summary, in `QuizV2Summary.test.tsx`.
 *
 * The loading screen's one hard rule is that it must never claim a step
 * that has not happened. Progress driven by a timer rather than by the
 * server's frames is how a stall becomes a lie — the bar reaches the end,
 * the student waits, and nothing has actually finished.
 */
import {
  act,
  cleanup,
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

// prefers-reduced-motion, as framer-motion reports it.
const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("framer-motion", async (orig) => ({
  ...(await orig<typeof import("framer-motion")>()),
  useReducedMotion: () => reduced.value,
}));

afterEach(() => cleanup());

// ── the loading screen (§6.1) ───────────────────────────────────────────────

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

it("draws those states on the rows, with a mark for each", () => {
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
  // The current row is heavier and a pending one is muted, in words'
  // weight and colour, never by fading the whole row.
  expect(
    screen.getByTestId("quiz-v2-step-write").children[1].className,
  ).toContain("font-semibold");
  expect(
    screen.getByTestId("quiz-v2-step-check").children[1].className,
  ).toContain("text-text-muted");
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

it("says what is happening, once", () => {
  const { rerender } = render(<QuizV2Loading step="concepts" rotateTips={false} />);
  // One title: the frame's top bar names the quiz, and this names the wait.
  // It is the bar's own label, not a second page heading.
  expect(screen.getByTestId("quiz-v2-loading-title")).toHaveTextContent(
    "Building your quiz",
  );
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent(
    "Finding key concepts…",
  );
  expect(screen.getByTestId("quiz-v2-step-read")).toHaveTextContent(
    "Reading slides and notes",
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
  expect(screen.getByTestId("quiz-v2-loading")).toHaveAttribute("aria-busy", "true");
  const bar = screen.getByRole("progressbar");
  expect(bar).toHaveAttribute("aria-valuenow", "50");
  expect(bar).toHaveAccessibleName("Building your quiz");
  expect(screen.getByTestId("quiz-v2-loading-pct")).toHaveTextContent("50%");
  // One live region, which carries the step.
  expect(screen.getByRole("status")).toHaveTextContent("Building your quiz. Writing questions…");
});

it("draws the track the way the study guide draws its own", () => {
  // `studyGuide/reader/GenerationBanner`: a 10px pill in the pale green,
  // filled in the brand green.
  render(<QuizV2Loading step="concepts" rotateTips={false} />);
  const fill = screen.getByTestId("quiz-v2-loading-bar");
  const track = fill.parentElement!;
  expect(twStyle(track).height).toBe("10px");
  expect(track.className).toContain("rounded-full");
  expect(track.className).toContain("bg-sap-100");
  expect(fill.className).toContain("bg-brand-forest");
  expect(fill.className).toContain("transition-[width]");
});

it("stands in the frame's column: no header, title or way out of its own", () => {
  render(<QuizV2Loading step="read" rotateTips={false} />);
  const root = screen.getByTestId("quiz-v2-loading");
  expect(root.className).toContain("flex-col");
  // Top-aligned like every other state: nothing centres it in the window.
  expect(root.className).not.toMatch(/h-dvh|min-h-screen|justify-center|place-items-center/);
  expect(screen.queryByTestId("quiz-v2-loading-header")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-loading-leave")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-loading-source")).toBeNull();
  expect(screen.queryByRole("banner")).toBeNull();
  // The step list is a house card.
  expect(screen.getByTestId("quiz-v2-step-read").parentElement!.className).toContain("card");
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
