// @vitest-environment jsdom
/**
 * `/quiz`: the quiz home, and the `?session=` forward (§3.6).
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

const replace = vi.fn();
const query = { value: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => query.value,
}));

const homeRendered = vi.fn();
vi.mock("./launcher/QuizLauncher", () => ({
  QuizLauncher: () => {
    homeRendered();
    return <div data-testid="quiz-v2-home" />;
  },
}));

import { QuizRoute } from "./QuizRoute";

afterEach(() => {
  cleanup();
  homeRendered.mockClear();
  replace.mockClear();
  query.value = new URLSearchParams();
});

it("renders the quiz home", () => {
  render(<QuizRoute />);
  expect(screen.getByTestId("quiz-v2-home")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

// ── §3.6: a session has its own URL ─────────────────────────────────────────

it("forwards ?session= to the session's own URL", () => {
  // Every link the app has already handed out — the Study hub's resume
  // card among them — spells it `?session=`. §3.6 gives a session its own
  // address so a refresh resumes at the same question and Back can mean
  // "leave this session"; the old spelling is forwarded, not broken.
  query.value = new URLSearchParams("session=qs_7&from=hub");
  render(<QuizRoute />);
  expect(replace).toHaveBeenCalledWith("/quiz/session/qs_7?from=hub");
});

it("does not draw the home while it is redirecting", () => {
  // The route it is about to reach mounts the session. The home drawn here
  // for a frame would read as the link having gone wrong.
  query.value = new URLSearchParams("session=qs_7");
  render(<QuizRoute />);
  expect(homeRendered).not.toHaveBeenCalled();
});
