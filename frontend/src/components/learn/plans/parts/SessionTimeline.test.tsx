// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SessionTimeline, timelineTopic } from "./SessionTimeline";
import { FIXTURE_TODAY, midtermPlan, nameOf } from "@/lib/plans/__fixtures__/plans";

afterEach(cleanup);
const steps = () => screen.getAllByTestId("plan-timeline-step");

describe("SessionTimeline (board 1's right column)", () => {
  it("lists each session, then the exam's day", () => {
    const plan = midtermPlan();
    render(<SessionTimeline sessions={plan.sessions} target={plan.target} nameOf={nameOf} today={FIXTURE_TODAY} />);
    expect(steps().map((s) => s.textContent)).toEqual([
      "Mon Dec 1 · Big-O notation", "Wed Dec 3 · Arrays, stacks and queues", "Today · Recursion and more",
      "Mon Dec 8 · Practice exam", "Wed Dec 10 · Midterm 1",
    ]);
    expect(steps().map((s) => s.dataset.step)).toEqual(["done", "done", "now", "upcoming", "exam"]);
    expect(steps()[2]).toHaveAttribute("aria-current", "step");
    expect(steps()[0].querySelector("svg")).not.toBeNull();
    expect(steps()[0].querySelector("b")).toHaveTextContent("Mon Dec 1");
    expect(steps()[2].querySelector("b")).toBeNull();
  });

  it("names an undated session by its number, and has no exam row without a dated target", () => {
    const plan = midtermPlan();
    const sessions = plan.sessions.map((s) => ({ ...s, date: null }));
    render(<SessionTimeline sessions={sessions} target={{ ...plan.target, kind: "course", date: null }} nameOf={nameOf} today={FIXTURE_TODAY} />);
    expect(steps().map((s) => s.textContent)).toEqual([
      "Session 1 · Big-O notation", "Session 2 · Arrays, stacks and queues", "Session 3 · Recursion and more", "Session 4 · Practice exam",
    ]);
  });

  it("says what a session covers in a few words", () => {
    expect(timelineTopic({ kind: "learn", concept_ids: [] }, nameOf)).toBe("");
    expect(timelineTopic({ kind: "learn", concept_ids: ["c-trees"] }, nameOf)).toBe("Trees");
    expect(timelineTopic({ kind: "practice_exam", concept_ids: ["c-trees"] }, nameOf)).toBe("Practice exam");
  });
});
