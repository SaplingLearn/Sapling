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

// §3.6: with the flag ON, `/quiz?session=` forwards to the session's own
// URL, so the v2 side of this component needs a router. The FLAG-OFF side
// deliberately does not — `QuizRoute` reads the flag and returns the old
// screen before anything here is touched, which is what the first two tests
// below pin. If a change makes the off path need this mock, that change
// leaked into flag-off behaviour.
const replace = vi.fn();
const query = { value: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => query.value,
}));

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
  replace.mockClear();
  query.value = new URLSearchParams();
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


// ── §3.6: a session has its own URL ─────────────────────────────────────────

it("forwards ?session= to the session's own URL", () => {
  // Every link the app has already handed out — the Study hub's resume
  // card among them — spells it `?session=`. §3.6 gives a session its own
  // address so a refresh resumes at the same question and Back can mean
  // "leave this session"; the old spelling is forwarded, not broken.
  flag.mockReturnValue("on");
  query.value = new URLSearchParams("session=qs_7&from=hub");
  render(<QuizRoute />);
  expect(replace).toHaveBeenCalledWith("/quiz/session/qs_7?from=hub");
});

it("does not mount the screen while it is redirecting", () => {
  // The route it is about to reach mounts the session. Rendering it here
  // too would load the same session twice.
  flag.mockReturnValue("on");
  query.value = new URLSearchParams("session=qs_7");
  render(<QuizRoute />);
  expect(v2Rendered).not.toHaveBeenCalled();
});

it("forwards nothing when the flag is off", () => {
  // The old quiz reads the same parameter and must keep working untouched.
  query.value = new URLSearchParams("session=qs_7");
  render(<QuizRoute />);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByTestId("old-quiz")).toBeInTheDocument();
});
