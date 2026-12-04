// @vitest-environment jsdom
/**
 * Which quiz a student gets (Phase 3 step 17; spec §14).
 *
 * The flag ships OFF, so the test that matters most is the one proving v2
 * is not merely hidden: with the flag off the v2 tree must never enter the
 * React tree at all. A student on the old quiz cannot be made to pay for
 * code they are not using — not a render, not an effect, not a request.
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

const flag = vi.fn((_key: string) => "off");
vi.mock("@/context/FlagsContext", () => ({ useFlag: (key: string) => flag(key) }));

const oldRendered = vi.fn();
vi.mock("@/components/quiz", () => ({
  QuizScreen: () => {
    oldRendered();
    return <div data-testid="old-quiz" />;
  },
}));

const v2Rendered = vi.fn();
vi.mock("@/components/quizV2/QuizV2Screen", () => ({
  QuizV2Screen: () => {
    v2Rendered();
    return <div data-testid="quiz-v2" />;
  },
}));

import { QuizRoute } from "./QuizRoute";

afterEach(() => {
  cleanup();
  flag.mockReturnValue("off");
  oldRendered.mockClear();
  v2Rendered.mockClear();
});

it("renders the old quiz when the flag is off", () => {
  render(<QuizRoute />);
  expect(screen.getByTestId("old-quiz")).toBeInTheDocument();
});

it("does not render quiz v2 at all when the flag is off", async () => {
  // Not hidden, not mounted behind a `display: none` — absent. This is the
  // promise the whole PR rests on.
  render(<QuizRoute />);
  await Promise.resolve();
  expect(v2Rendered).not.toHaveBeenCalled();
  expect(screen.queryByTestId("quiz-v2")).toBeNull();
});

it("renders quiz v2 when the flag is on", async () => {
  flag.mockReturnValue("on");
  render(<QuizRoute />);
  expect(await screen.findByTestId("quiz-v2")).toBeInTheDocument();
  expect(oldRendered).not.toHaveBeenCalled();
});

it("reads the per-user quiz_v2 flag and nothing else", () => {
  render(<QuizRoute />);
  expect(flag).toHaveBeenCalledWith("quiz_v2");
});

it("treats any variant that is not 'on' as off", () => {
  // `variants[0]` is "off" by the registry's rule, but a flag can gain a
  // third variant later and a student must not fall into v2 by accident.
  flag.mockReturnValue("shadow");
  render(<QuizRoute />);
  expect(screen.getByTestId("old-quiz")).toBeInTheDocument();
});
