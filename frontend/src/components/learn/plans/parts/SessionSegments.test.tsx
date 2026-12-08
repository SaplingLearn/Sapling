// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SessionSegments, segmentsCaption } from "./SessionSegments";
import { FIXTURE_TODAY, finishedPlan, midtermPlan } from "@/lib/plans/__fixtures__/plans";
import type { PlanSession } from "@/lib/plans/types";

afterEach(cleanup);
const segs = () => Array.from(screen.getByTestId("plan-segments").firstElementChild!.children) as HTMLElement[];

describe("SessionSegments (board 10's bar)", () => {
  it("draws a segment per session: done, today's, the rest", () => {
    render(<SessionSegments sessions={midtermPlan().sessions} today={FIXTURE_TODAY} />);
    expect(segs().map((s) => s.dataset.state)).toEqual(["done", "done", "now", "todo"]);
    expect(segs()[2].className).toContain("bg-brand-forest/35");
    expect(screen.getByTestId("plan-segments")).toHaveTextContent("Session 3 of 4 · today");
  });

  it("a next session on another day is not 'now', and says its day", () => {
    const sessions: PlanSession[] = midtermPlan().sessions.slice(0, 3).map((s, i) =>
      ({ ...s, state: i === 0 ? "done" : i === 1 ? "next" : "upcoming", date: ["2025-12-03", "2025-12-09", "2025-12-11"][i] }));
    render(<SessionSegments sessions={sessions} today={FIXTURE_TODAY} />);
    expect(segs().map((s) => s.dataset.state)).toEqual(["done", "todo", "todo"]);
    expect(screen.getByTestId("plan-segments")).toHaveTextContent("Session 2 of 3 · Tue Dec 9");
  });

  it("captions a plan not started, and one with nothing left", () => {
    const fresh: PlanSession[] = midtermPlan().sessions.map((s, i) => ({ ...s, state: i === 0 ? "next" : "upcoming", date: null, session_id: null, finished_at: null }));
    expect(segmentsCaption(fresh, FIXTURE_TODAY)).toEqual({ lead: "Not started", tail: "session 1 whenever you’re ready" });
    // session 1 open but not wrapped up: the plan has started
    const opened = fresh.map((s) => (s.index === 1 ? { ...s, session_id: "s-1" } : s));
    expect(segmentsCaption(opened, FIXTURE_TODAY)).toEqual({ lead: "Session 1 of 4", tail: "whenever you’re ready" });
    expect(segmentsCaption(finishedPlan().sessions, FIXTURE_TODAY)).toEqual({ lead: "4 of 4 done", tail: null });
  });

  it("takes a caption of its own", () => {
    render(<SessionSegments sessions={midtermPlan().sessions} today={FIXTURE_TODAY} caption="Mine" />);
    expect(screen.getByTestId("plan-segments")).toHaveTextContent(/^Mine$/);
  });
});
