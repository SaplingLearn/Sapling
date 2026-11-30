// @vitest-environment jsdom
/**
 * The shell's two passive feedback prompts and their pacing
 * (lib/feedbackPacing.ts): the "What's clicking?" pulse (FeedbackFlow, due
 * PULSE_DELAY_MS after load) and "How was that session?" (SessionFeedbackGlobal,
 * on leaving /learn after a wrap-up). A live walkthrough had the pulse land mid
 * check-in, right after the first diagnostic answer, and the session prompt
 * follow when the student went on to /study. #762: both are full-screen modals
 * that once stacked on each other, and the last-session context once outlived
 * its session.
 *
 * `Learning` stands in for a tutor screen's half of the contract: it holds
 * prompts while its session is open and, when the session ends, releases them
 * and remembers the ended session — the legacy Learn screen's behaviour.
 * LoopLearn (Tutor V2) holds and releases the same way (LoopLearn.test.tsx) but
 * remembers nothing: its wrap-up asks inline (WrapUpRating) and it forgets any
 * ended session left over (LoopLearn.tutorV2.test.tsx, U9).
 */

import React, { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";

const nav = vi.hoisted(() => ({ pathname: "/learn", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", isAuthenticated: true }),
}));
vi.mock("@/lib/api", () => ({ submitFeedback: vi.fn(async () => ({})) }));
// `feedback_pulse` gates the pulse; these tests run with it on unless one turns it off.
const flags = vi.hoisted(() => ({ feedback_pulse: "on" } as Record<string, string>));
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (k: string) => flags[k] ?? "off",
  useFlagMap: () => ({ flags, ready: true }),
}));

import { FeedbackFlow, PULSE_DELAY_MS } from "./FeedbackFlow";
import { SessionFeedbackGlobal } from "./SessionFeedbackGlobal";
import { ToastProvider } from "./ToastProvider";
import { __resetScrollLocksForTests } from "@/lib/useScrollLock";
import {
  __resetFeedbackPacingForTests,
  ANY_PROMPT_GAP_MS,
  FIRST_SEEN_KEY,
  mayPrompt,
  noteLearningSession,
  PULSE_COOLDOWN_MS,
  PULSE_GRACE_MS,
  recordPrompt,
  rememberEndedSession,
  SESSION_PROMPT_COOLDOWN_MS,
  useFeedbackHold,
} from "@/lib/feedbackPacing";

const PULSE = "What's clicking?";
const SESSION = "How was that session?";
const PULSE_DELAY = PULSE_DELAY_MS;
const ENDED_KEY = "sapling_last_session_context";

type Phase = "probe" | "check" | "close";
interface ShellProps {
  /** A tutor screen on /learn: the session on screen and its phase. */
  learning?: { session: string; phase: Phase };
  /** Another surface's activity in progress (a review item, a retention check). */
  activity?: boolean;
}

function Learning({ session, phase }: { session: string; phase: Phase }) {
  useFeedbackHold(phase !== "close");
  useEffect(() => {
    noteLearningSession(session);
    if (phase === "close") rememberEndedSession({ sessionId: session, topic: "Recursion" });
  }, [session, phase]);
  return null;
}

function Activity() {
  useFeedbackHold(true);
  return null;
}

function Shell({ learning, activity }: ShellProps) {
  return (
    <ToastProvider>
      {learning && <Learning {...learning} />}
      {activity && <Activity />}
      <FeedbackFlow />
      <SessionFeedbackGlobal />
    </ToastProvider>
  );
}

function navigate(view: ReturnType<typeof render>, pathname: string, props: ShellProps = {}, search = "") {
  nav.pathname = pathname;
  nav.search = search;
  view.rerender(<Shell {...props} />);
}

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const promptedSessions = (): string[] => JSON.parse(localStorage.getItem("sapling_feedback_sessions") ?? "[]");

/** /learn: session s1's check-in starts, runs `ms`, then wraps up. */
function sessionThatWrapsUpAfter(ms: number) {
  const view = render(<Shell learning={{ session: "s1", phase: "probe" }} />);
  advance(ms);
  view.rerender(<Shell learning={{ session: "s1", phase: "close" }} />);
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  nav.pathname = "/learn";
  nav.search = "";
  localStorage.clear();
  // A settled student: past the new-student grace, so the pulse may ask.
  localStorage.setItem(FIRST_SEEN_KEY, String(Date.now() - 30 * 24 * 60 * 60 * 1000));
  sessionStorage.clear();
  __resetFeedbackPacingForTests();
  flags.feedback_pulse = "on";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetScrollLocksForTests();
});

describe("never mid-learning", () => {
  it.each<Phase>(["probe", "check"])("no pulse during the %s, however long it runs — deferred, not spent", (phase) => {
    render(<Shell learning={{ session: "s1", phase }} />);
    advance(PULSE_DELAY);
    advance(20 * 60_000);
    expect(screen.queryByText(PULSE)).toBeNull();
    expect(localStorage.getItem("sapling_last_feedback")).toBeNull();
  });

  it("a pulse that came due during the check-in opens after the wrap-up", () => {
    const view = render(<Shell learning={{ session: "s1", phase: "probe" }} />);
    advance(PULSE_DELAY); // the first diagnostic answer, in the walkthrough
    expect(screen.queryByText(PULSE)).toBeNull();
    view.rerender(<Shell learning={{ session: "s1", phase: "check" }} />);
    advance(5 * 60_000);
    expect(screen.queryByText(PULSE)).toBeNull();

    view.rerender(<Shell learning={{ session: "s1", phase: "close" }} />);
    expect(screen.getByText(PULSE)).toBeInTheDocument();
    expect(promptedSessions()).toEqual(["s1"]);
  });

  it("a deferred pulse opens at the next break when the student leaves mid-session", () => {
    const view = render(<Shell learning={{ session: "s1", phase: "check" }} />);
    advance(PULSE_DELAY);
    navigate(view, "/dashboard");
    expect(screen.getByText(PULSE)).toBeInTheDocument();
    expect(screen.queryByText(SESSION)).toBeNull(); // nothing wrapped up: nothing to ask about
    expect(promptedSessions()).toEqual(["s1"]);
  });

  it("no pulse over a review item or retention check on another page; it opens once that ends", () => {
    const view = render(<Shell />, {});
    navigate(view, "/study", { activity: true });
    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
    navigate(view, "/study", { activity: false });
    expect(screen.getByText(PULSE)).toBeInTheDocument();
  });

  it("the end-of-session prompt waits out an activity already in progress where the student lands", () => {
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study", { activity: true });
    expect(screen.queryByText(SESSION)).toBeNull();
    navigate(view, "/study", { activity: false });
    expect(screen.getByText(SESSION)).toBeInTheDocument();
  });
});

describe("at most one feedback prompt per learning session", () => {
  it("a pulse shown in the session skips that session's end-of-session prompt", () => {
    const view = sessionThatWrapsUpAfter(PULSE_DELAY); // the pulse waited for the wrap-up
    expect(screen.getByText(PULSE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    navigate(view, "/study");
    expect(screen.queryByText(SESSION)).toBeNull();
    expect(sessionStorage.getItem(ENDED_KEY)).toBeNull(); // consumed: it can't come back later
    expect(localStorage.getItem("sapling_last_session_feedback")).toBeNull();
  });

  it("the end-of-session prompt skips a pulse that comes due later in that session", () => {
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study");
    expect(screen.getByText(SESSION)).toBeInTheDocument();
    expect(screen.getByText("Recursion")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));

    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
    expect(promptedSessions()).toEqual(["s1"]);
  });

  it("a session that had a prompt allows no other, past the same-day gap; another session may", () => {
    const t0 = Date.now();
    recordPrompt("session", "s1", t0);
    const nextDay = t0 + ANY_PROMPT_GAP_MS + 1;
    expect(mayPrompt("global", "s1", nextDay)).toBe(false);
    expect(mayPrompt("global", "s2", nextDay)).toBe(true);
    expect(mayPrompt("global", null, nextDay)).toBe(true);
  });
});

describe("a dismissal counts as shown", () => {
  it("the pulse is recorded the moment it opens, so Not now spends it", () => {
    const view = render(<Shell />);
    navigate(view, "/dashboard");
    advance(PULSE_DELAY);
    expect(screen.getByText(PULSE)).toBeInTheDocument();
    expect(localStorage.getItem("sapling_last_feedback")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    // A reload restarts the 45s timer; the dismissal still holds the cooldown.
    cleanup();
    __resetFeedbackPacingForTests();
    render(<Shell />);
    advance(PULSE_DELAY * 2);
    expect(screen.queryByText(PULSE)).toBeNull();
  });

  it("Skip on the session prompt spends it: a second session's wrap-up the same day asks nothing", () => {
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study");
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(localStorage.getItem("sapling_last_session_feedback")).not.toBeNull();

    navigate(view, "/learn", { learning: { session: "s2", phase: "probe" } });
    navigate(view, "/learn", { learning: { session: "s2", phase: "close" } });
    navigate(view, "/dashboard");
    expect(screen.queryByText(SESSION)).toBeNull();
  });
});

describe("cross-session cooldowns", () => {
  it("each kind keeps its cooldown (pulse 14 days, session prompt 7 days), and any two prompts are a day apart", () => {
    const t0 = Date.now();
    recordPrompt("global", null, t0);
    expect(mayPrompt("global", null, t0 + PULSE_COOLDOWN_MS)).toBe(false);
    expect(mayPrompt("global", null, t0 + PULSE_COOLDOWN_MS + 1)).toBe(true);
    expect(mayPrompt("session", null, t0 + ANY_PROMPT_GAP_MS)).toBe(false);
    expect(mayPrompt("session", null, t0 + ANY_PROMPT_GAP_MS + 1)).toBe(true);

    localStorage.clear();
    localStorage.setItem(FIRST_SEEN_KEY, String(t0 - 30 * 24 * 60 * 60 * 1000)); // still settled
    recordPrompt("session", null, t0);
    expect(mayPrompt("session", null, t0 + SESSION_PROMPT_COOLDOWN_MS)).toBe(false);
    expect(mayPrompt("session", null, t0 + SESSION_PROMPT_COOLDOWN_MS + 1)).toBe(true);
    expect(mayPrompt("global", null, t0 + ANY_PROMPT_GAP_MS)).toBe(false);
    expect(mayPrompt("global", null, t0 + ANY_PROMPT_GAP_MS + 1)).toBe(true);
  });

  it("storage that cannot be read asks nothing rather than asking on every load", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(mayPrompt("global", null)).toBe(false);
    expect(mayPrompt("session", "s1")).toBe(false);
  });
});

describe("only one feedback prompt on screen at a time (#762)", () => {
  // ?testFeedback= forces a prompt past the pacing, so only the slot decides.
  it("leaving /learn while the pulse is open does not stack the session prompt on it", () => {
    nav.search = "testFeedback=session";
    const view = render(<Shell />);
    advance(PULSE_DELAY);
    expect(screen.getByText(PULSE)).toBeInTheDocument();

    navigate(view, "/dashboard");
    expect(screen.queryByText(SESSION)).toBeNull();
    // Skipped, not spent: nothing was recorded for a prompt that never showed.
    expect(localStorage.getItem("sapling_last_session_feedback")).toBeNull();
  });

  it("the pulse does not open on top of an open session prompt", () => {
    nav.search = "testFeedback=session";
    const view = render(<Shell />);
    navigate(view, "/dashboard", {}, "testFeedback=global");
    expect(screen.getByText(SESSION)).toBeInTheDocument();

    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
  });

  it("closing a prompt gives the slot back", () => {
    nav.search = "testFeedback=session";
    const view = render(<Shell />);
    advance(PULSE_DELAY);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(PULSE)).toBeNull();

    navigate(view, "/dashboard");
    expect(screen.getByText(SESSION)).toBeInTheDocument();
  });
});

describe("the end-of-session prompt's trigger", () => {
  it("leaving /learn without a wrap-up asks nothing", () => {
    const view = render(<Shell learning={{ session: "s1", phase: "check" }} />);
    navigate(view, "/dashboard");
    expect(screen.queryByText(SESSION)).toBeNull();
  });

  it("the ended-session context is consumed when the prompt reads it, so it can't label a later prompt", () => {
    sessionStorage.setItem(ENDED_KEY, JSON.stringify({ sessionId: "s1", topic: "Recursion" }));
    const view = render(<Shell />);
    navigate(view, "/dashboard");
    expect(screen.getByText("Recursion")).toBeInTheDocument();
    expect(sessionStorage.getItem(ENDED_KEY)).toBeNull();
  });

  it("?testFeedback=session on /learn still forces the prompt on the way out (Figma recipes)", () => {
    recordPrompt("session", null); // inside every cooldown
    nav.search = "testFeedback=session";
    const view = render(<Shell />);
    navigate(view, "/dashboard"); // the nav link drops the query string
    expect(screen.getByText(SESSION)).toBeInTheDocument();
  });
});

describe("the feedback_pulse flag", () => {
  it("off: the pulse never opens, and spends nothing (no first-seen clock, no prompt recorded)", () => {
    flags.feedback_pulse = "off";
    localStorage.removeItem(FIRST_SEEN_KEY);
    render(<Shell />);
    advance(PULSE_DELAY * 3);
    expect(screen.queryByText(PULSE)).toBeNull();
    expect(localStorage.getItem(FIRST_SEEN_KEY)).toBeNull();
    expect(localStorage.getItem("sapling_last_feedback")).toBeNull();
  });

  it("off: ?testFeedback=global still shows it (the E2E and Figma hook)", () => {
    flags.feedback_pulse = "off";
    nav.search = "testFeedback=global";
    render(<Shell />);
    advance(1_000);
    expect(screen.getByText(PULSE)).toBeTruthy();
  });

  it("off: the end-of-session prompt is not behind it", () => {
    flags.feedback_pulse = "off";
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study");
    expect(screen.getByText(SESSION)).toBeInTheDocument();
    expect(screen.queryByText(PULSE)).toBeNull();
  });
});

describe("how often the pulse asks", () => {
  it("never asks a new student in their first days", () => {
    localStorage.removeItem(FIRST_SEEN_KEY);
    render(<Shell />);
    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
    // ...and starts the clock for when it may.
    expect(Number(localStorage.getItem(FIRST_SEEN_KEY))).toBeGreaterThan(0);
    expect(PULSE_GRACE_MS).toBeGreaterThan(0);
  });

  it("waits out the cooldown after it last asked", () => {
    localStorage.setItem("sapling_last_feedback", String(Date.now() - PULSE_COOLDOWN_MS + 60_000));
    render(<Shell />);
    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
  });

  it("never opens over a quiz, and doesn't spend its chance there", () => {
    nav.pathname = "/quiz";
    render(<Shell />);
    advance(PULSE_DELAY);
    expect(screen.queryByText(PULSE)).toBeNull();
    expect(localStorage.getItem("sapling_last_feedback")).toBeNull();
  });
});
