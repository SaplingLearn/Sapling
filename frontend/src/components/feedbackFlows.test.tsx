// @vitest-environment jsdom
/**
 * The shell's passive feedback prompt and its pacing (lib/feedbackPacing.ts):
 * "How was that session?" (SessionFeedbackGlobal, on leaving /learn after a
 * wrap-up). The site-wide "What's clicking?" pulse that once shared the shell
 * with it was deleted with its `feedback_pulse` flag (Trov 199); the pacing's
 * pure rules for both kinds are still pinned here. #762: the last-session
 * context once outlived its session.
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
  recordPrompt,
  rememberEndedSession,
  SESSION_PROMPT_COOLDOWN_MS,
  useFeedbackHold,
} from "@/lib/feedbackPacing";

const SESSION = "How was that session?";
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
  // A settled student: past the new-student grace.
  localStorage.setItem(FIRST_SEEN_KEY, String(Date.now() - 30 * 24 * 60 * 60 * 1000));
  sessionStorage.clear();
  __resetFeedbackPacingForTests();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetScrollLocksForTests();
});

describe("never mid-learning", () => {
  it("the end-of-session prompt waits out an activity already in progress where the student lands", () => {
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study", { activity: true });
    expect(screen.queryByText(SESSION)).toBeNull();
    navigate(view, "/study", { activity: false });
    expect(screen.getByText(SESSION)).toBeInTheDocument();
  });
});

describe("at most one feedback prompt per learning session", () => {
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

describe("with no site-wide pulse", () => {
  it("the end-of-session prompt still asks, and nothing else does", () => {
    const view = sessionThatWrapsUpAfter(10_000);
    navigate(view, "/study");
    expect(screen.getByText(SESSION)).toBeInTheDocument();
    expect(screen.queryByText("What's clicking?")).toBeNull();
  });
});
