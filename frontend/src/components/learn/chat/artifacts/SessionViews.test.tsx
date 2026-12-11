// @vitest-environment jsdom
/** Today's plan (Tutor plans board 2) and the session summary (the route read back). */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tierWord } from "@/lib/levels";
import { meterTier } from "../../tutor/TutorPages";
import { PLAN_COPY, PlanView, SUMMARY_COPY, SummaryView, type PlanContext } from "./SessionViews";
import type { ConceptRow } from "./model";
import { MIDTERM_CONTEXT, TODAY_ROWS, todayPlan } from "./__fixtures__/todayPlan";

afterEach(cleanup);

const plan = (over: Parameters<typeof todayPlan>[0] = {}, extra: { plan?: PlanContext } = {}) =>
  render(<PlanView a={todayPlan(over)} {...extra} />);
const stop = (id: string) => screen.getByTestId(`artifact-plan-${id}`);
const steps = () => screen.getAllByTestId(/^plan-step-/).map((s) => [s.dataset.testid?.replace("plan-step-", ""), s.dataset.state]);

describe("PlanView: today's plan", () => {
  it("is the route through today's concepts, in order, then Wrap up", () => {
    plan();
    const route = screen.getByRole("list", { name: PLAN_COPY.route });
    expect(within(route).getAllByRole("heading", { level: 4 }).map((h) => h.textContent))
      .toEqual(["Big-O notation", "Recursion", "The call stack", "Linked lists", PLAN_COPY.wrap]);
    expect(screen.getByTestId("plan-stop-wrap").textContent).toContain(PLAN_COPY.wrapLine);
  });

  it("makes the concept being taught the current stop: the large card, here, the current step", () => {
    plan();
    expect(stop("rec").getAttribute("aria-current")).toBe("step");
    expect(stop("rec").dataset.state).toBe("now");
    expect(within(stop("rec")).getByText(PLAN_COPY.here)).toBeTruthy();
    expect(within(stop("rec")).getByRole("heading", { level: 4 }).className).toContain("h-serif");
    for (const id of ["bigo", "stack", "ll"]) {
      expect(stop(id).getAttribute("aria-current")).toBeNull();
      expect(within(stop(id)).queryByText(PLAN_COPY.here)).toBeNull();
      expect(within(stop(id)).getByRole("heading", { level: 4 }).className).not.toContain("h-serif");
    }
  });

  it("moves the large card to the next concept in place: the same stops, re-laid", () => {
    const { rerender } = plan();
    const before = stop("stack");
    const moved = TODAY_ROWS.map((r) => ({ ...r, state: r.id === "rec" ? "done" as const : r.id === "stack" ? "now" as const : r.state }));
    rerender(<PlanView a={todayPlan({ rows: moved })} />);
    expect(stop("stack")).toBe(before);
    expect(within(stop("stack")).getByText(PLAN_COPY.here)).toBeTruthy();
    expect(within(stop("rec")).queryByText(PLAN_COPY.here)).toBeNull();
    expect(stop("rec").dataset.state).toBe("done");
    expect(screen.getByTestId("plan-step-learn").textContent).toContain("2 of 4 done");
  });

  it("checks the stops already done, with the level they reached, and says when one went unchecked", () => {
    plan({ rows: [TODAY_ROWS[0], { ...TODAY_ROWS[1], state: "skipped" }, { ...TODAY_ROWS[2], state: "now" }, TODAY_ROWS[3]] });
    expect(stop("bigo").dataset.state).toBe("done");
    expect(stop("bigo").textContent).toContain(`${PLAN_COPY.checked} Proficient · 86%`);
    expect(stop("rec").dataset.state).toBe("skipped");
    expect(stop("rec").textContent).toContain(PLAN_COPY.unchecked);
    expect(stop("rec").textContent).not.toContain(PLAN_COPY.checked);
  });

  it("tags each concept by its kind in the board's words, and gives a reason line", () => {
    plan({ rows: [...TODAY_ROWS, { id: "q", name: "Queues", score: 0.9, state: "next", kind: "sibling" }, { id: "x", name: "Heaps", score: null, state: "next", kind: "mystery" }] });
    expect(stop("bigo").textContent).toContain("Practice again");
    expect(stop("rec").textContent).toContain("Keep going");
    expect(stop("stack").textContent).toContain("New");
    expect(stop("q").textContent).toContain("Practice again");
    expect(stop("x").textContent).not.toMatch(/Practice again|Keep going|New/);
    expect(stop("rec").textContent).toContain("You’ve made a start on this.");
    expect(stop("stack").textContent).toContain("New today.");
  });

  it("says why a goal session plans a concept, over its kind's line", () => {
    plan({ rows: [{ ...TODAY_ROWS[1], reason: "prerequisite" }, { ...TODAY_ROWS[2], reason: "goal" }] });
    expect(stop("rec").textContent).toContain("Prerequisite for your goal");
    expect(stop("stack").textContent).toContain("Your selected goal");
    expect(stop("stack").textContent).not.toContain("New today.");
  });

  it("shows each concept's ring and level in the tier's ink, with no percent before a measurement", () => {
    plan();
    const level = within(stop("rec")).getByText("Developing · 52%");
    expect(level.className).toContain("text-warn");
    expect(within(stop("ll")).getByText("Getting started · 24%").className).toContain("text-err");
    expect(within(stop("stack")).getByText("Not started").className).toContain("text-text-muted");
    expect(stop("stack").textContent).not.toMatch(/\d+%/);
  });

  it("walks the session's four steps off its real stage", () => {
    plan();
    expect(steps()).toEqual([["checkin", "done"], ["plan", "done"], ["learn", "now"], ["wrap", "todo"]]);
    expect(screen.getByTestId("plan-step-learn").textContent).toContain("1 of 4 done");
    // one current step in the plan: the route's stop
    expect(screen.getByTestId("artifact-plan").querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(screen.getByTestId("plan-step-wrap").textContent).toContain("at the end");
    cleanup();
    plan({ stage: "closed", rows: TODAY_ROWS.map((r) => ({ ...r, state: "done" as const })) });
    expect(steps().map(([, s]) => s)).toEqual(["done", "done", "done", "done"]);
    expect(screen.getByTestId("plan-stop-wrap").dataset.state).toBe("done");
  });

  it("before the plan starts: Plan is the step, and the first concept is up first, not current", () => {
    plan({ stage: "plan", rows: TODAY_ROWS.map((r) => ({ ...r, state: "next" as const })) });
    expect(steps()).toEqual([["checkin", "done"], ["plan", "now"], ["learn", "todo"], ["wrap", "todo"]]);
    expect(within(stop("bigo")).getByText(PLAN_COPY.upFirst)).toBeTruthy();
    expect(stop("bigo").getAttribute("aria-current")).toBeNull();
  });

  it("once every concept is through, Wrap up is the step and the stop", () => {
    plan({ stage: "wrap", rows: TODAY_ROWS.map((r) => ({ ...r, state: "done" as const })) });
    expect(screen.getByTestId("plan-step-wrap").dataset.state).toBe("now");
    expect(screen.getByTestId("plan-stop-wrap").dataset.state).toBe("now");
    expect(screen.getByTestId("plan-stop-wrap").textContent).toContain(PLAN_COPY.wrapNow);
    expect(screen.queryByText(PLAN_COPY.here)).toBeNull();
  });

  it("reads the stage off the rows when the artifact carries none", () => {
    plan({ stage: undefined });
    expect(screen.getByTestId("artifact-plan").dataset.stage).toBe("learn");
  });

  it("heads the plan with its title and what today holds", () => {
    plan();
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(PLAN_COPY.title);
    expect(screen.getByTestId("plan-sub").textContent).toBe("4 concepts · picked from your check-in");
    cleanup();
    plan({ checkIn: false });
    expect(screen.getByTestId("plan-sub").textContent).toBe("4 concepts");
    expect(screen.getByTestId("plan-step-checkin").textContent).toContain("skipped");
  });

  it("with no plan: no plan chip and no goal strip; a goal session's goal is the chip", () => {
    plan();
    expect(screen.queryByTestId("plan-chip")).toBeNull();
    expect(screen.queryByTestId("plan-goal")).toBeNull();
    cleanup();
    plan({ goal: "Recursion and Linked lists" });
    expect(screen.getByTestId("plan-chip").textContent).toBe("Recursion and Linked lists");
    expect(screen.queryByTestId("plan-goal")).toBeNull();
  });

  it("in a plan: no chip (the session's top bar names the plan), no length on the line, and the goal strip closes it", () => {
    plan({ goal: "Recursion and Linked lists" }, { plan: MIDTERM_CONTEXT });
    expect(screen.queryByTestId("plan-chip")).toBeNull();
    expect(screen.getByTestId("plan-sub").textContent).toBe("4 concepts · picked from your check-in");
    const goal = screen.getByRole("region", { name: "Midterm 1" });
    expect(goal.dataset.testid).toBe("plan-goal");
    expect(goal.textContent).toContain("2 of 6 ready · 3 more today");
    const states = within(goal).getAllByRole("listitem").map((li) => [li.textContent, li.dataset.state]);
    expect(states).toEqual([
      ["Big-O notation, ready", "ready"], ["Arrays, ready", "ready"], ["Recursion, in today’s plan", "today"],
      ["The call stack, in today’s plan", "today"], ["Linked lists, in today’s plan", "today"], ["Trees, not yet", "todo"],
    ]);
  });

  it("the goal strip leaves out a concept the course no longer has, never a stand-in name", () => {
    const plan2 = { ...MIDTERM_CONTEXT, plan: { ...MIDTERM_CONTEXT.plan, concept_ids: [...MIDTERM_CONTEXT.plan.concept_ids, "c-gone"] } };
    plan({}, { plan: plan2 });
    const goal = screen.getByTestId("plan-goal");
    expect(screen.queryByTestId("plan-goal-c-gone")).toBeNull();
    expect(goal.textContent).not.toMatch(/\bConcept\b/);
    expect(goal.textContent).toContain("2 of 6 ready");
  });

  it("past eight concepts the goal strip is bars only, each name kept in its title and for screen readers", () => {
    // A plan at its bound: 40 concepts in the narrow artifacts pane.
    const ids = Array.from({ length: 40 }, (_, i) => `g${i}`);
    const big: PlanContext = {
      ...MIDTERM_CONTEXT,
      plan: { ...MIDTERM_CONTEXT.plan, concept_ids: ids },
      concepts: new Map(ids.map((id, i) => [id, { name: `Concept ${i}`, score: i < 10 ? 0.95 : null }])),
    };
    plan({}, { plan: big });
    const goal = screen.getByTestId("plan-goal");
    expect(goal.textContent).toContain("10 of 40 ready");
    const items = within(goal).getAllByRole("listitem");
    expect(items).toHaveLength(40);
    expect(within(goal).getByRole("list").dataset.compact).toBe("true");
    const first = screen.getByTestId("plan-goal-g0");
    expect(first.title).toBe("Concept 0: ready");
    // The name is not drawn: its only text is the screen-reader one.
    expect(first.querySelectorAll("span")).toHaveLength(1);
    expect(first.querySelector("span")!.className).toContain("sr-only");
    expect(first.textContent).toBe("Concept 0, ready");
  });

  it("at eight or fewer the goal strip names each concept under its bar", () => {
    plan({}, { plan: MIDTERM_CONTEXT });
    const list = within(screen.getByTestId("plan-goal")).getByRole("list");
    expect(list.dataset.compact).toBeUndefined();
    expect(screen.getByTestId("plan-goal-bigo").querySelector(".truncate")!.textContent).toContain("Big-O");
  });

  it("has no buttons: the plan phase's own Change the plan edits it", () => {
    plan();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("never says anything is due", () => {
    plan({}, { plan: MIDTERM_CONTEXT });
    expect(screen.getByTestId("artifact-plan").textContent).not.toMatch(/\bdue\b|overdue|review/i);
  });
});

const word = (s: number | null) => tierWord(meterTier(s, true), true);
const summary = (extra: Partial<{ stats: { graded: number; firstTime: number; hints: number }; nextTime: string; recap: string }> = {}, rows?: ConceptRow[]) =>
  render(<SummaryView word={word} a={{ kind: "summary", id: "summary", title: "Session summary", ladder: true, rows: rows ?? [
    { id: "a", name: "Big-O", score: 0.86, start: 0.84, state: "done" },
    { id: "b", name: "Recursion", score: 0.46, start: 0.18, state: "done" },
    { id: "c", name: "Linked lists", score: 0.2, start: 0.4, state: "done" },
  ], ...extra }} />);

describe("SummaryView", () => {
  it("leads with what moved up, and reads each concept from → to", () => {
    summary();
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Recursion moved up");
    const rec = screen.getByTestId("artifact-summary-row-b").textContent ?? "";
    expect(rec).toContain(SUMMARY_COPY.up);
    expect(rec).toContain("Getting started");
    expect(rec).toContain("to");
    expect(rec).toContain("Developing");
    const ll = screen.getByTestId("artifact-summary-row-c").textContent ?? "";
    expect(ll).toContain(SUMMARY_COPY.down);
    expect(ll).not.toContain(SUMMARY_COPY.up);
    expect(screen.getByTestId("artifact-summary-row-a").textContent).toContain(SUMMARY_COPY.held);
  });

  it("says so when nothing changed level", () => {
    summary({}, [{ id: "a", name: "Big-O", score: 0.86, start: 0.84, state: "done" }]);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(SUMMARY_COPY.still);
  });

  it("shows the three readouts, the recap and the next-time line", () => {
    summary({ stats: { graded: 1, firstTime: 1, hints: 0 }, recap: "You traced it by hand.", nextTime: "If stuck, base case first." });
    const readouts = screen.getByLabelText(SUMMARY_COPY.readouts);
    expect(within(readouts).getAllByRole("term").map((t) => t.textContent)).toEqual([SUMMARY_COPY.graded1, SUMMARY_COPY.firstTime, SUMMARY_COPY.hints]);
    expect(within(readouts).getAllByRole("definition").map((d) => d.textContent)).toEqual(["1", "1", "0"]);
    expect(screen.getByTestId("artifact-summary-recap").textContent).toBe("You traced it by hand.");
    expect(screen.getByTestId("artifact-summary-next").textContent).toBe("If stuck, base case first.");
  });

  it("leaves out a next-time line and readouts it has not got, never a fixed line in their place", () => {
    summary();
    expect(screen.queryByTestId("artifact-summary-next")).toBeNull();
    expect(screen.queryByText(SUMMARY_COPY.nextTime)).toBeNull();
    expect(screen.queryByRole("term")).toBeNull();
    expect(screen.queryByTestId("artifact-summary-recap")).toBeNull();
  });
});
