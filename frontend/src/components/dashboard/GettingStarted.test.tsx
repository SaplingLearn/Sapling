// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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
import { GettingStartedCard, showGettingStartedAgain, useGettingStarted } from "./GettingStarted";

const DOCS = "/api/documents/user/u1";
const QUIZZES = "/api/quiz/attempts?user_id=u1&limit=20";
const QUIZ_V2 = "/api/quiz/v2/history?user_id=u1&limit=50";
const KEY = "sapling.getting-started.v1:u1";

const navigate = vi.fn();
const openCourses = vi.fn();

function Harness({ courses = 1, sessions = 0 }: { courses?: number; sessions?: number }) {
  const state = useGettingStarted({ courses, sessions });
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
    [QUIZ_V2]: { sessions: [] },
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

  it("starts for a new student with courses: four stops, none of them the courses", async () => {
    answers[DOCS] = { documents: [] };
    render(<Harness />);
    const card = await screen.findByTestId("dashboard-getting-started");
    expect(within(card).getByRole("heading", { name: "Getting started" })).toBeTruthy();
    expect(screen.queryByTestId("dashboard-getting-started-step-courses")).toBeNull();
    expect(within(card).getAllByRole("listitem").map(li => li.getAttribute("data-testid"))).toEqual(
      ["file", "tutor", "study", "deadlines"].map(id => `dashboard-getting-started-step-${id}`),
    );
    // The courses chosen at setup are not progress on the card.
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("0 of 4 done");
    expect(step("file").getAttribute("data-state")).toBe("next");
    expect(within(step("file")).getByTestId("dashboard-getting-started-start-here")).toBeTruthy();
    expect(screen.getByTestId("dashboard-getting-started-go").textContent).toBe("Go to Library");

    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(navigate).toHaveBeenCalledWith("/library");
    // The page it opens runs its tour.
    expect(tour().pending?.id).toBe("file");
    expect(stored()).toEqual({ started: true, closed: false, celebrated: [], calendarSeen: false });
  });

  it("ticks a step from the student's data, celebrates it, and moves on to the next", async () => {
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("1 of 4 done");
    expect(step("file").getAttribute("data-state")).toBe("done");
    expect(step("file").textContent).toContain("Your first file is in");
    expect(step("tutor").getAttribute("data-state")).toBe("next");
    expect(step("study").getAttribute("data-state")).toBe("todo");

    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(navigate).toHaveBeenCalledWith("/learn");
    expect(stored()).toEqual({ started: true, closed: false, celebrated: ["file"], calendarSeen: false });
    expect(tour().pending?.id).toBe("tutor");
  });

  it("the first time it shows a step to take, queues one pointer at it, not the whole welcome", async () => {
    const { unmount } = render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(tour().pending?.id).toBe("start");
    // Once per device.
    window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: null }));
    unmount();
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(tour().pending).toBeNull();
  });

  it("\"Show me around\" is what starts the whole welcome", async () => {
    window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: null }));
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("dashboard-getting-started-tour"));
    expect(tour().pending?.id).toBe("welcome");
  });

  it("celebrates a step once: on the next visit it is only ticked", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["file"] }));
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("file").getAttribute("data-state")).toBe("done");
    expect(step("file").textContent).not.toContain("Your first file is in");
  });

  it("doesn't start for a student who has already used the tutor", () => {
    render(<Harness sessions={3} />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it("once started, stays as the student makes progress", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["file"] }));
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("tutor").getAttribute("data-state")).toBe("done");
    expect(step("tutor").textContent).toContain("First session done");
    expect(step("study").getAttribute("data-state")).toBe("next");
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

  it("with no courses, the courses step is listed first and opens the dashboard's dialog", async () => {
    answers[DOCS] = { documents: [] };
    render(<Harness courses={0} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("courses").getAttribute("data-state")).toBe("next");
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("0 of 5 done");
    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(openCourses).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(tour().pending?.id).toBe("start"); // no page, so no page tour
  });

  it("once the courses are in, their step leaves the list without counting as done", async () => {
    answers[DOCS] = { documents: [] };
    const { rerender } = render(<Harness courses={0} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("courses")).toBeTruthy();
    rerender(<Harness courses={2} />);
    expect(screen.queryByTestId("dashboard-getting-started-step-courses")).toBeNull();
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("0 of 4 done");
    expect(step("file").getAttribute("data-state")).toBe("next");
    expect(stored().celebrated).toEqual([]);
  });

  it("with no courses, the file step adds courses first: Upload needs a course to file into", async () => {
    answers[DOCS] = { documents: [] };
    render(<Harness courses={0} />);
    fireEvent.click(within(await screen.findByTestId("dashboard-getting-started-step-file")).getByRole("button"));
    expect(openCourses).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(tour().pending?.id).not.toBe("file");
  });

  it("the Study step opens Study with its tour, and is done on a finished quiz", async () => {
    const { unmount } = render(<Harness />);
    const row = await screen.findByTestId("dashboard-getting-started-step-study");
    expect(row.textContent).toContain("Practice in Study");
    fireEvent.click(within(row).getByRole("button"));
    expect(navigate).toHaveBeenCalledWith("/study");
    expect(tour().pending?.id).toBe("study");
    unmount();

    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "completed" }] };
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["file"] }));
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("study").getAttribute("data-state")).toBe("done");
    expect(step("study").textContent).toContain("First quiz done. Your results shape what comes next.");
  });

  it("as the next step, Study says what it is for and its button opens it", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [] }));
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("study").getAttribute("data-state")).toBe("next");
    expect(step("study").textContent).toContain("Pick a course and practice with a quiz, flashcards or a study guide.");
    expect(screen.getByTestId("dashboard-getting-started-go").textContent).toBe("Open Study");
  });

  it("the deadlines step is a look: done once its button has been pressed, whatever the calendar holds", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [] }));
    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "completed" }] };
    const { unmount } = render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    // Not done from data: nothing here reads the calendar or the deadlines.
    expect(asked.some(key => key.includes("calendar"))).toBe(false);
    expect(step("deadlines").getAttribute("data-state")).toBe("next");
    expect(step("deadlines").textContent).toContain("Check your deadlines");
    expect(step("deadlines").textContent).toContain("See your due dates in one place, and sync them with Google Calendar.");
    expect(screen.getByTestId("dashboard-getting-started-go").textContent).toBe("Open Calendar");

    fireEvent.click(screen.getByTestId("dashboard-getting-started-go"));
    expect(navigate).toHaveBeenCalledWith("/calendar");
    expect(tour().pending?.id).toBe("deadlines");
    expect(stored().calendarSeen).toBe(true);
    // Not celebrated on the page being left: that would use it up unseen.
    expect(stored().celebrated).not.toContain("deadlines");
    unmount();

    // Back on the dashboard: ticked and said, and with it everything is done.
    render(<Harness sessions={1} />);
    const card = await screen.findByTestId("dashboard-getting-started");
    expect(card.getAttribute("data-complete")).toBe("true");
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("4 of 4 done");
    expect(within(card).getByRole("status").textContent).toBe("You've seen your calendar.");
    await waitFor(() => expect(stored().celebrated).toContain("deadlines"));
  });

  it("a later step's row goes straight to its page, and only the Calendar's is ticked by it", async () => {
    render(<Harness />);
    fireEvent.click(within(await screen.findByTestId("dashboard-getting-started-step-deadlines")).getByRole("button"));
    expect(navigate).toHaveBeenCalledWith("/calendar");
    expect(stored().calendarSeen).toBe(true);
    expect(step("deadlines").getAttribute("data-state")).toBe("done");
    // Said when the student is back from the Calendar, not here on the way out.
    expect(step("deadlines").textContent).not.toContain("You've seen your calendar.");
    expect(stored().celebrated).not.toContain("deadlines");
    // Opening Study from its row is not Study done.
    fireEvent.click(within(step("study")).getByRole("button"));
    expect(step("study").getAttribute("data-state")).toBe("todo");
  });

  it("with everything done, says so and hands back to today's plan", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [], calendarSeen: true }));
    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "completed" }] };
    render(<Harness sessions={2} />);
    const card = await screen.findByTestId("dashboard-getting-started");
    expect(card.getAttribute("data-complete")).toBe("true");
    expect(within(card).getByRole("heading", { name: "You're all set" })).toBeTruthy();
    expect(card.textContent).toContain("You've tried every part of Sapling. Today's plan takes it from here.");
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("4 of 4 done");
    // Nothing left to point at or walk through.
    expect(tour().pending).toBeNull();
    expect(screen.queryByTestId("dashboard-getting-started-tour")).toBeNull();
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
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("0 of 2 done");
  });

  it("with Study hidden there is no Study step", async () => {
    flags = { guided_onboarding: "on", hide_study: "on" };
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(screen.queryByTestId("dashboard-getting-started-step-study")).toBeNull();
    expect(screen.getByTestId("dashboard-getting-started-progress").textContent).toBe("1 of 3 done");
  });

  it("with Quiz hidden there is no Study step either (its tick is a finished quiz), and no attempts read", async () => {
    flags = { guided_onboarding: "on", hide_quiz: "on" };
    render(<Harness />);
    await screen.findByTestId("dashboard-getting-started");
    expect(screen.queryByTestId("dashboard-getting-started-step-study")).toBeNull();
    expect(asked).not.toContain(QUIZZES);
    expect(asked).not.toContain(QUIZ_V2);
  });

  it("waits for its reads instead of guessing", () => {
    delete answers[QUIZZES];
    render(<Harness />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it("a finished quiz v2 session ticks the Study step too", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: ["file"] }));
    answers[QUIZ_V2] = { sessions: [{ id: "s1", completed_at: "2026-12-09T20:00:00Z" }] };
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("study").getAttribute("data-state")).toBe("done");
  });

  it("waits for the quiz v2 read too", () => {
    delete answers[QUIZ_V2];
    render(<Harness />);
    expect(screen.getByTestId("no-card")).toBeTruthy();
  });

  it("a finished quiz doesn't count an abandoned one", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: false, celebrated: [] }));
    answers[QUIZZES] = { total: 1, limit: 20, offset: 0, attempts: [{ status: "abandoned" }] };
    render(<Harness sessions={1} />);
    await screen.findByTestId("dashboard-getting-started");
    expect(step("study").getAttribute("data-state")).toBe("next");
  });
});

describe("showGettingStartedAgain (Settings)", () => {
  it("brings back a closed card as it first showed, and lets the pointer run again", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ started: true, closed: true, celebrated: ["file", "tutor"], calendarSeen: true }));
    window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: null }));
    render(<Harness sessions={1} />);
    expect(screen.getByTestId("no-card")).toBeTruthy();

    act(() => showGettingStartedAgain("u1"));
    expect(await screen.findByTestId("dashboard-getting-started")).toBeTruthy();
    // Done steps are celebrated again, the Calendar is to be looked at again.
    expect(step("file").textContent).toContain("Your first file is in");
    expect(step("deadlines").getAttribute("data-state")).not.toBe("done");
    expect(stored()).toMatchObject({ started: true, closed: false, calendarSeen: false });
    expect(tour().welcomeSeen).toBe(false);
    expect(tour().pending?.id).toBe("start");
  });

  it("comes back for a student who is no longer new, and only for the one asked for", () => {
    window.localStorage.setItem("sapling.getting-started.v1:u2", JSON.stringify({ started: true, closed: true, celebrated: [] }));
    showGettingStartedAgain("u1");
    expect(stored()).toEqual({ started: true, closed: false, celebrated: [], calendarSeen: false });
    expect(JSON.parse(window.localStorage.getItem("sapling.getting-started.v1:u2")!).closed).toBe(true);
  });
});
