// @vitest-environment jsdom
/**
 * `/quiz`: the quiz screen, and the `?session=` forward (§3.6).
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

const v2Rendered = vi.fn();
vi.mock("./QuizV2Screen", () => ({
  QuizV2Screen: () => {
    v2Rendered();
    return <div data-testid="quiz-v2" />;
  },
}));

import { QuizRoute } from "./QuizRoute";

afterEach(() => {
  cleanup();
  v2Rendered.mockClear();
  replace.mockClear();
  query.value = new URLSearchParams();
});

it("renders the quiz", () => {
  render(<QuizRoute />);
  expect(screen.getByTestId("quiz-v2")).toBeInTheDocument();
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

it("does not mount the screen while it is redirecting", () => {
  // The route it is about to reach mounts the session. Rendering it here
  // too would load the same session twice.
  query.value = new URLSearchParams("session=qs_7");
  render(<QuizRoute />);
  expect(v2Rendered).not.toHaveBeenCalled();
});
