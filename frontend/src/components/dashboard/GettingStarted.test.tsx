// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("../Icon", () => ({ Icon: () => null }));

let flags: Record<string, string> = {};
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags[key] ?? "off",
  useFlagMap: () => ({ flags, ready: true }),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));

/** The reads the card adds, answered by key; a missing key is "not answered yet". */
let answers: Record<string, unknown> = {};
const asked: string[] = [];
vi.mock("@/lib/readCache", () => ({
  useRead: (spec: { key: string } | null) => {
    if (spec) asked.push(spec.key);
    return { data: spec ? answers[spec.key] : undefined, error: null, reload: async () => {} };
  },
}));

import { parseTourMemory, tourKey } from "../tour/tourStore";
import { GettingStartedCard, useGettingStarted } from "./GettingStarted";

const DOCS = "/api/documents/user/u1";
const QUIZZES = "/api/quiz/attempts?user_id=u1&limit=20";
const CALENDAR = "/api/calendar/status/u1";
const KEY = "sapling.getting-started.v1:u1";

const navigate = vi.fn();
const openCourses = vi.fn();

function Harness({ courses = 1, sessions = 0, deadlines = 0 }: { courses?: number; sessions?: number; deadlines?: number }) {
  const state = useGettingStarted({ courses, sessions, deadlines });
  return state ? (
    <GettingStartedCard state={state} stage navigate={navigate} openCourses={openCourses} />
  ) : (
    <p data-testid="no-card" />
  );
}

const stored = () => JSON.parse(window.localStorage.getItem(KEY) ?? "null");
const tour = () => parseTourMemory(window.localStorage.getItem(tourKey("u1")));
const step = (id: string) => screen.getByTestId(`dashboard-getting-started-step-${id}`);

beforeEach(() => {
  flags = { guided_onboarding: "on" };
  answers = {
    [DOCS]: { documents: [{ id: "d1" }] },
    [QUIZZES]: { total: 0, limit: 20, offset: 0, attempts: [] },
    [CALENDAR]: { connected: false },
  };
  asked.length = 0;
  window.localStorage.clear();
  navigate.mockReset();
  openCourses.mockReset();
});
afterEach(() => cleanup());

describe("Getting started (flag guided_onboarding)", () => {
  it("is off with the flag off, and reads nothing extra", () => {
    flags = {};
    render(<Harness />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(asked).toEqual([]);
  });

  it("starts for a new student: progress made, the file from onboarding celebrated, the tutor next", async () => {
    render(<Harness />);
    const card = await screen.findByTestId("dashboard-getting-started");
    expect(within(card).getByRole("heading", { name: "Getting started" })).toBeTruthy();
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("2 of 5 done");
    expect(step("courses").getAttribute("data-state")).toBe("done");
    expect(step("file").getAttribute("data-state")).toBe("done");
    expect(step("file").textContent).toContain("Your first file is in");
    expect(step("tutor").getAttribute("data-state")).toBe("next");
    expect(within(step("tutor")).getByTestId("dashboard-getting-started-start-here")).toBeTruthy();
    expect(step("quiz").getAttribute("data-state")).toBe("todo");

    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(navigate).toHaveBeenCalledWith("/learn");
    expect(stored()).toEqual({ started: true, closed: false, celebrated: ["courses", "file"] });
    // The page it opens runs its tour.
    expect(tour().pending?.id).toBe("tutor");
  });

  it("queues the dashboard's welcome tour once, the first time it shows a step to take", async () => {
    const { unmount } = render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(tour().pending?.id).toBe("welcome");
    window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: null }));
    unmount();
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(tour().pending).toBeNull();
    // A student who passed it by can have it again.
    fireEvent.click(screen.getByTestId("dashboard-getting-started-tour"));
    expect(tour().pending?.id).toBe("welcome");
  });

  it("celebrates a step once: on the next visit it is only ticked", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["courses", "file"] }));
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("file").textContent).not.toContain("Your first file is in");
  });

  it("doesn't start for a student who has already used the tutor", () => {
    render(<Harness sessions={3} />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it("once started, stays as the student makes progress", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["courses", "file"] }));
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("tutor").getAttribute("data-state")).toBe("done");
    expect(step("tutor").textContent).toContain("First session done");
    expect(step("quiz").getAttribute("data-state")).toBe("next");
  });

  it("closes for good", async () => {
    const { unmount } = render(<Harness />);
    fireEvent.click(await screen.findByTestId("dashboard-getting-started-close"));
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(stored().closed).toBe(true);
    unmount();
    render(<Harness />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
  });

  it("with no courses, the courses step is next and opens the dashboard's dialog", async () => {
    answers[DOCS] = { documents: [] };
    render(<Harness courses={0} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("courses").getAttribute("data-state")).toBe("next");
    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(openCourses).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(tour().pending?.id).toBe("welcome"); // no page, so no page tour
  });

  it("with no courses, the file step adds courses first: Upload needs a course to file into", async () => {
    answers[DOCS] = { documents: [] };
    render(<Harness courses={0} />);
    fireEvent.click(within(await screen.findByTestId("dashboard-getting-started-step-file")).getByRole("button"));
    expect(openCourses).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(tour().pending?.id).not.toBe("file");
  });

  it("a later step's row goes straight to its page", async () => {
    render(<Harness />);
    fireEvent.click(within(await screen.findByTestId("dashboard-getting-started-step-quiz")).getByRole("button"));
    expect(navigate).toHaveBeenCalledWith("/quiz");
    expect(tour().pending?.id).toBe("quiz");
  });

  it("with everything done, says so and hands back to today's plan", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [] }));
    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "completed" }] };
    answers[CALENDAR] = { connected: true };
    render(<Harness sessions={2} />);
    const card = await screen.findByTestId("dashboard-getting-started");
    expect(card.getAttribute("data-complete")).toBe("true");
    expect(within(card).getByRole("heading", { name: "You're all set" })).toBeTruthy();
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("5 of 5 done");
    fireEvent.click(screen.getByTestId("dashboard-getting-started-finish"));
    expect(screen.getByTestId("no-card")).toBeTruthy();
  });

  it("a hidden feature's step is left out, and its read is not made", async () => {
    flags = { guided_onboarding: "on", hide_library: "on", hide_calendar: "on" };
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(screen.queryByTestId("dashboard-getting-started-step-file")).toBeNull();
    expect(screen.queryByTestId("dashboard-getting-started-step-deadlines")).toBeNull();
    expect(asked).not.toContain(DOCS);
    expect(asked).not.toContain(CALENDAR);
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("1 of 3 done");
  });

  it("waits for its reads instead of guessing", () => {
    delete answers[QUIZZES];
    render(<Harness />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it("a finished quiz doesn't count an abandoned one", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [] }));
    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "abandoned" }] };
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("quiz").getAttribute("data-state")).toBe("next");
  });
});
