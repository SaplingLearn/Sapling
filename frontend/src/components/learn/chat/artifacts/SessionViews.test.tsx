// @vitest-environment jsdom
/** The plan (today's route) and the session summary (the route read back). */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tierWord } from "@/lib/levels";
import { meterTier } from "../../tutor/TutorPages";
import { PLAN_COPY, PlanView, SUMMARY_COPY, SummaryView } from "./SessionViews";
import type { ConceptRow } from "./model";

afterEach(cleanup);

const ROWS: ConceptRow[] = [
  { id: "a", name: "Big-O", score: 0.86, state: "done" },
  { id: "b", name: "Recursion", score: 0.42, state: "now" },
  { id: "c", name: "Linked lists", score: null, state: "next" },
];
const plan = (rows = ROWS, extra: { onConcept?: (id: string) => void; onMap?: () => void } = {}) =>
  render(<PlanView a={{ kind: "plan", id: "plan", title: "Today's plan", goal: null, rows, ladder: true }} {...extra} />);

describe("PlanView", () => {
  it("lists the concepts in order and says where the student is", () => {
    plan();
    const route = screen.getByRole("list", { name: PLAN_COPY.route });
    expect(within(route).getAllByRole("listitem").map((li) => li.textContent?.replace(/^\d*/, "").trim().split(/Checked|Now|Next/)[0])).toEqual(["Big-O", "Recursion", "Linked lists"]);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Recursion");
    expect(screen.getByText(PLAN_COPY.onNow)).toBeTruthy();
    expect(screen.getByText("Concept 2 of 3 · 1 checked")).toBeTruthy();
    expect(screen.getByTestId("artifact-plan").textContent).toContain("1/3 checked");
  });

  it("marks done, now and next apart, the one being taught as the current step", () => {
    plan();
    expect(screen.getByTestId("artifact-plan-b").getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("artifact-plan-a").getAttribute("aria-current")).toBeNull();
    expect(screen.getByTestId("artifact-plan-a").textContent).toContain("Checked");
    expect(screen.getByTestId("artifact-plan-c").textContent).toContain("Next");
  });

  it("does not call a concept the plan passed without a check done", () => {
    plan([{ ...ROWS[0], state: "skipped" }, { ...ROWS[1], state: "skipped" }, { ...ROWS[2], state: "skipped" }]);
    expect(screen.getByTestId("artifact-plan").textContent).toContain("0/3 checked");
    expect(screen.getByTestId("artifact-plan-a").textContent).toContain("Not checked");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(PLAN_COPY.through);
    expect(screen.getByText(PLAN_COPY.unchecked)).toBeTruthy();
    expect(screen.queryByText(PLAN_COPY.allDone)).toBeNull();
  });

  it("shows each concept's level, with no percent before a measurement", () => {
    plan();
    expect(screen.getByTestId("artifact-plan-a").textContent).toContain("Proficient · 86%");
    expect(screen.getByTestId("artifact-plan-b").textContent).toContain("Developing · 42%");
    expect(screen.getByTestId("artifact-plan-c").textContent).toContain("Not started");
    expect(screen.getByTestId("artifact-plan-c").textContent).not.toMatch(/\d+%/);
  });

  it("goes to a concept and to the map when it can, as named buttons", () => {
    const onConcept = vi.fn();
    const onMap = vi.fn();
    plan(ROWS, { onConcept, onMap });
    fireEvent.click(screen.getByRole("button", { name: /^3\. Linked lists: Next/ }));
    expect(onConcept).toHaveBeenCalledWith("c");
    fireEvent.click(screen.getByRole("button", { name: PLAN_COPY.map }));
    expect(onMap).toHaveBeenCalled();
    expect(screen.getByText(PLAN_COPY.left)).toBeTruthy();
  });

  it("is read-only without handlers: no buttons", () => {
    plan();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("names the first concept before the plan starts, and says when it is all done", () => {
    plan(ROWS.map((r) => ({ ...r, state: "next" as const })));
    expect(screen.getByText(PLAN_COPY.upFirst)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Big-O");
    cleanup();
    plan(ROWS.map((r) => ({ ...r, state: "done" as const })));
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(PLAN_COPY.allDone);
    expect(screen.getByText(PLAN_COPY.done)).toBeTruthy();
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

  it("falls back to the fixed next-time line, and leaves out readouts it has not got", () => {
    summary();
    expect(screen.getByTestId("artifact-summary-next").textContent).toBe(SUMMARY_COPY.pickUp);
    expect(screen.queryByRole("term")).toBeNull();
    expect(screen.queryByTestId("artifact-summary-recap")).toBeNull();
  });
});
