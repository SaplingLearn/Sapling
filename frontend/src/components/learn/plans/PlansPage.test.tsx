// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "framer-motion";

const api = vi.hoisted(() => ({ listPlans: vi.fn() }));
vi.mock("@/lib/plans/api", () => api);

import { PlansPage } from "./PlansPage";
import type { PlanCourse } from "./pageProps";
import { CS112, FIXTURE_TODAY, MA242, finishedPlan, midtermPlan, planNodes, stoppedPlan } from "@/lib/plans/__fixtures__/plans";
import type { Plan, PlanSession } from "@/lib/plans/types";

const WR150 = "course-wr150";
const EMPTY = "course-empty";

const course = (id: string, code: string, color: string) =>
  ({ course_id: id, course_code: code, course_name: `${code} name`, code, color }) as PlanCourse;
const COURSES = [course(CS112, "CS 112", "var(--info)"), course(MA242, "MA 242", "var(--warn)"), course(WR150, "WR 150", "var(--sap-500)"), course(EMPTY, "PH 101", "var(--err)")];

const session = (index: number, over: Partial<PlanSession>): PlanSession => ({
  index, kind: "learn", state: "upcoming", date: null, concept_ids: [], check_in: false, session_id: null, finished_at: null, ...over,
});

/** Board 10's Problem set 6: session 1 done, session 2 on Tue Dec 9. */
const problemSet = (): Plan => midtermPlan({
  id: "plan-ps6", course_id: MA242,
  target: { kind: "assignment", ref_id: "ps-6", title: "Problem set 6", date: "2025-12-12", concept_ids: [] },
  concept_ids: ["c-bigo", "c-rec", "c-lists", "c-trees"],
  sessions: [session(1, { state: "done", date: "2025-12-03" }), session(2, { state: "next", date: "2025-12-09" }), session(3, { date: "2025-12-11" })],
});

/** Board 10's Whole course: six sessions, none started, no days. */
const wholeCourse = (): Plan => midtermPlan({
  id: "plan-wr", course_id: WR150,
  target: { kind: "course", ref_id: null, title: "Whole course", date: null, concept_ids: [] },
  concept_ids: ["c-rec", "c-stack"],
  sessions: [1, 2, 3, 4, 5, 6].map((i) => session(i, { state: i === 1 ? "next" : "upcoming" })),
});

/** Every plan's concepts, on the Tutor's graph (a concept not on it is left out). */
const NODES = [
  ...planNodes(),
  ...planNodes(finishedPlan().concept_ids.map((id) => ({ id, name: id, skill: null }))),
  ...planNodes(stoppedPlan().concept_ids.map((id) => ({ id, name: id, skill: null })), MA242),
];

const PLANS = () => [midtermPlan(), problemSet(), wholeCourse(), finishedPlan(), stoppedPlan()];

function setup(over: Partial<React.ComponentProps<typeof PlansPage>> = {}) {
  const props = {
    userId: "u1", courses: COURSES, courseId: CS112, nodes: NODES, edges: [],
    onOpenPlan: vi.fn(async () => {}), onNewPlan: vi.fn(), onStartSession: vi.fn(async () => {}),
    onCreated: vi.fn(), ...over,
  };
  render(<PlansPage {...props} />);
  return props;
}

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FIXTURE_TODAY);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
  MotionGlobalConfig.skipAnimations = false;
});

describe("Plans (board 10)", () => {
  it("reads every course's plans and lays out the head", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup();
    await screen.findByTestId("plans-active-plan-midterm1");
    expect(api.listPlans).toHaveBeenCalledWith("u1", null);
    expect(screen.getByRole("heading", { level: 1, name: "Plans" })).toBeInTheDocument();
    expect(screen.getByText("Every plan in every course. Open one to see its sessions and concepts.")).toBeInTheDocument();
    const filter = screen.getByRole("group", { name: "Course" });
    expect(within(filter).getAllByRole("button").map((b) => b.textContent)).toEqual(["All courses", "CS 112", "MA 242", "WR 150", "PH 101"]);
    expect(screen.getByTestId("plans-filter-all")).toHaveAttribute("aria-pressed", "true");
  });

  it("draws a card per active plan, the forest border on the one with a session today", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup();
    const mid = await screen.findByRole("article", { name: "Midterm 1" });
    expect(mid).toHaveAttribute("data-testid", "plans-active-plan-midterm1");
    expect(mid).toHaveTextContent("CS 112");
    expect(mid).toHaveTextContent("Exam on Wed Dec 10 · 4 sessions");
    expect(screen.getByTestId("plans-ready-plan-midterm1")).toHaveTextContent("2 of 6 ready");
    expect(mid).toHaveTextContent("Session 3 of 4 · today");
    expect(mid.className).toContain("border-brand-forest");
    expect(mid).toHaveAttribute("data-now", "true");

    const ps = screen.getByRole("article", { name: "Problem set 6" });
    expect(ps).toHaveTextContent("Assignment on Fri Dec 12 · 3 sessions");
    expect(ps).toHaveTextContent("Session 2 of 3 · Tue Dec 9");
    expect(ps.className).not.toContain("border-brand-forest");

    const wr = screen.getByRole("article", { name: "Whole course" });
    expect(wr).toHaveTextContent("Your own pace · 6 sessions");
    expect(wr).toHaveTextContent("Not started · session 1 whenever you’re ready");
    expect(within(screen.getByTestId("plans-active")).getByText("3 plans")).toBeInTheDocument();
  });

  it("starts the next session: primary on its day, Start early before a later one, Start session 1 when not started", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    const { onStartSession } = setup();
    const today = await screen.findByTestId("plans-start-plan-midterm1");
    expect(today).toHaveTextContent("Start session 3");
    expect(today.className).toContain("btn--primary");
    expect(screen.getByTestId("plans-start-plan-ps6")).toHaveTextContent(/^Start early$/);
    expect(screen.getByTestId("plans-start-plan-ps6").className).not.toContain("btn--primary");
    expect(screen.getByTestId("plans-start-plan-wr")).toHaveTextContent(/^Start session 1$/);
    fireEvent.click(today);
    expect(onStartSession).toHaveBeenCalledWith("plan-midterm1", 3);
    fireEvent.click(screen.getByTestId("plans-start-plan-ps6"));
    expect(onStartSession).toHaveBeenLastCalledWith("plan-ps6", 2);
  });

  it("says so when a start is refused", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup({ onStartSession: vi.fn(async () => { throw new Error("409"); }) });
    fireEvent.click(await screen.findByTestId("plans-start-plan-midterm1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't start that session. Try again.");
    expect(screen.getByTestId("plans-start-plan-midterm1")).not.toBeDisabled();
  });

  it("Open goes into an active plan (a refusal says so); a Finished row is its own summary and opens nothing", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    const { onOpenPlan } = setup();
    fireEvent.click(await screen.findByTestId("plans-open-plan-ps6"));
    expect(onOpenPlan).toHaveBeenLastCalledWith(expect.objectContaining({ id: "plan-ps6" }));
    // the course page shows only its course's active plan, so an ended plan has nowhere to open
    const ended = screen.getByTestId("plans-ended-plan-quiz2");
    expect(ended.tagName).toBe("LI");
    expect(within(ended).queryByRole("button")).toBeNull();
    fireEvent.click(ended);
    expect(onOpenPlan).toHaveBeenCalledTimes(1);
  });

  it("a refused Open says so under the card", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup({ onOpenPlan: vi.fn().mockRejectedValue(new Error("409")) });
    fireEvent.click(await screen.findByTestId("plans-open-plan-ps6"));
    expect(await screen.findByTestId("plans-start-error-plan-ps6")).toHaveTextContent("Couldn't start that session. Try again.");
  });

  it("lists ended plans: the sessions and days, the readiness at the end, or Stopped early", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup();
    const quiz2 = await screen.findByTestId("plans-ended-plan-quiz2");
    expect(quiz2).toHaveTextContent("Quiz 2");
    expect(quiz2).toHaveTextContent("CS 112");
    expect(quiz2).toHaveTextContent("4 sessions · Nov 12 to Nov 20");
    expect(quiz2).toHaveTextContent("4 of 5 ready at the end");
    const quiz3 = screen.getByTestId("plans-ended-plan-quiz3");
    expect(quiz3).toHaveTextContent("MA 242");
    expect(quiz3).toHaveTextContent("Stopped after 1 of 3 sessions · Nov 6");
    expect(quiz3).toHaveTextContent("Stopped early");
    expect(quiz3).not.toHaveTextContent("ready at the end");
    expect(within(screen.getByTestId("plans-finished")).getByText("2 plans")).toBeInTheDocument();
  });

  it("filters by course, and the head's New plan is for the filtered course (else the Tutor's)", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    const { onNewPlan } = setup();
    await screen.findByTestId("plans-active-plan-midterm1");
    const add = screen.getByTestId("plans-new");
    expect(add.className).toBe("btn");
    fireEvent.click(add);
    expect(onNewPlan).toHaveBeenLastCalledWith(CS112);

    fireEvent.click(screen.getByTestId(`plans-filter-${MA242}`));
    expect(screen.getByTestId(`plans-filter-${MA242}`)).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.queryByTestId("plans-active-plan-midterm1")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId("plans-ended-plan-quiz2")).not.toBeInTheDocument());
    expect(screen.getByTestId("plans-active-plan-ps6")).toBeInTheDocument();
    expect(screen.getByTestId("plans-ended-plan-quiz3")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("plans-new"));
    expect(onNewPlan).toHaveBeenLastCalledWith(MA242);
  });

  it("a filter with nothing in it says so in a line", async () => {
    api.listPlans.mockResolvedValue(PLANS());
    setup();
    await screen.findByTestId("plans-active-plan-midterm1");
    fireEvent.click(screen.getByTestId(`plans-filter-${EMPTY}`));
    expect(await screen.findByTestId("plans-none")).toHaveTextContent("No plans for PH 101 yet.");
    await waitFor(() => expect(screen.queryByTestId("plans-active")).not.toBeInTheDocument());
  });

  it("shows cards' shapes while loading", () => {
    api.listPlans.mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getByTestId("plans-loading")).toBeInTheDocument();
    expect(screen.getByTestId("plans-filter")).toBeInTheDocument();
  });

  it("a failed read says so and tries again", async () => {
    api.listPlans.mockRejectedValueOnce(new Error("404")).mockResolvedValue(PLANS());
    setup();
    expect(await screen.findByTestId("plans-failed")).toHaveTextContent("Couldn't load your plans.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("plans-active-plan-midterm1")).toBeInTheDocument();
    expect(api.listPlans).toHaveBeenCalledTimes(2);
  });

  it("no plans at all: an empty state with New plan, for the filtered course (else the Tutor's)", async () => {
    api.listPlans.mockResolvedValue([]);
    const { onNewPlan } = setup({ courseId: null });
    expect(await screen.findByTestId("plans-empty")).toHaveTextContent("No plans yet");
    fireEvent.click(screen.getByTestId("plans-empty-new"));
    expect(onNewPlan).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByTestId(`plans-filter-${MA242}`));
    fireEvent.click(screen.getByTestId("plans-empty-new"));
    expect(onNewPlan).toHaveBeenLastCalledWith(MA242);
  });

  it("has no bar of its own: the Tutor sidebar beside it is the way back", async () => {
    api.listPlans.mockResolvedValue([]);
    setup();
    await screen.findByTestId("plans-empty");
    expect(screen.queryByTestId("plans-back")).toBeNull();
  });
});
