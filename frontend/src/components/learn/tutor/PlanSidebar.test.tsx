// @vitest-environment jsdom
// A plan session's sidebar (board 13) and its folded rail (board 4).
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ reduced: false }));
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  return { ...actual, useReducedMotion: () => fx.reduced };
});
import { MIDTERM_SKILLS, midtermPlan, nameOf } from "@/lib/plans/__fixtures__/plans";
import { PlanSidebar, type PlanSidebarProps, type TodayRow } from "./PlanSidebar";
import { RAIL_W, SIDEBAR_W } from "./useTutorLayout";


// The fixture's session 3 is on Fri Dec 5, 2025, and its exam on Wed Dec 10 (the countdown's "in 5 days").
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2025, 11, 5, 12)); });
afterEach(() => { cleanup(); vi.useRealTimers(); fx.reduced = false; });

const TODAY: TodayRow[] = [
  { nodeId: "c-bigo", name: "Big-O notation", state: "done" },
  { nodeId: "c-rec", name: "Recursion", state: "current" },
  { nodeId: "c-stack", name: "The call stack", state: "todo" },
  { nodeId: "c-lists", name: "Linked lists", state: "todo" },
];

function renderSidebar(over: Partial<PlanSidebarProps> = {}) {
  const props: PlanSidebarProps = {
    plan: midtermPlan(), todayRows: TODAY, folded: false,
    onBack: vi.fn(), backLabel: "Tutor", nameOf, skillById: MIDTERM_SKILLS, ...over,
  };
  return { props, ...render(<PlanSidebar {...props} />) };
}

describe("PlanSidebar, unfolded (board 13)", () => {
  it("heads with ‹ Tutor (back to the Tutor's home; the bar's breadcrumb goes to the course) and the plan's title alone (the exam row says its day)", () => {
    const { props } = renderSidebar();
    expect(screen.getByTestId("plan-sidebar").getAttribute("data-folded")).toBe("false");
    const back = screen.getByTestId("plan-sidebar-back");
    expect(back.textContent).toContain("Tutor");
    expect(back.getAttribute("aria-label")).toBe("Back to Tutor");
    fireEvent.click(back);
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Midterm 1" })).toBeTruthy();
    const text = screen.getByTestId("plan-sidebar").textContent ?? "";
    expect(text).not.toContain("Plan · ");
    expect(text).not.toContain("Exam on");
    expect(text).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\bDec \d/i); // no days anywhere (owner, 2026-12-06)
  });

  it("lists each session on a timeline: its day as a mark, its length, its concepts as level dots and a count; this one is raised", () => {
    renderSidebar();
    const one = screen.getByTestId("plan-sidebar-session-1");
    expect(one.getAttribute("data-state")).toBe("done");
    expect(screen.queryByTestId("plan-sidebar-day")).toBeNull(); // no date marks (owner, 2026-12-06)
    expect(one.textContent).toContain("1 concept");
    expect(one.textContent).not.toContain("Big-O notation"); // a row not raised shows dots, not a run of names
    expect([...within(one).getByTestId("plan-sidebar-dots").querySelectorAll("[data-level]")].map((d) => d.getAttribute("data-level"))).toEqual(["profic"]);
    expect(within(one).getByTestId("plan-sidebar-dots").textContent).toBe("1 Proficient");
    const now = screen.getByTestId("plan-sidebar-session-3");
    expect(now.getAttribute("aria-current")).toBe("step");
    expect(now.textContent).toContain("Session 3");
    expect(now.textContent).not.toContain("today"); // no "· today" (owner, 2026-12-06)
    expect(now.textContent).not.toMatch(/\d concepts?/); // its checklist lists them
    expect(screen.getByTestId("plan-sidebar").textContent).not.toMatch(/\bmin\b/); // no minutes (owner, 2026-12-06): nothing in a session keeps time
    const four = screen.getByTestId("plan-sidebar-session-4");
    expect(four.textContent).toContain("Practice exam");
    expect(four.textContent).toContain("1 concept");
  });

  it("closes the timeline with the exam: a diamond, its day and its countdown by the local day", () => {
    renderSidebar();
    const exam = screen.getByTestId("plan-sidebar-exam");
    expect(exam.textContent).toBe("Exam: Midterm 1, in 5 days"); // its name and countdown, no date mark
    vi.setSystemTime(new Date(2025, 11, 9, 23, 30)); // late the evening before: tomorrow, not "in 0 days"
    cleanup();
    renderSidebar();
    expect(screen.getByTestId("plan-sidebar-exam").textContent).toContain("tomorrow");
  });

  it("the rail is forest down from each session done, quiet after the rest; the last row runs on to the exam", () => {
    renderSidebar();
    const rail = (n: number) => screen.getByTestId(`plan-sidebar-session-${n}`).className;
    expect(rail(1)).toContain("before:bg-brand-forest");
    expect(rail(2)).toContain("before:bg-brand-forest");
    expect(rail(3)).toContain("before:bg-ink-300");
    expect(rail(4)).toContain("before:content-");
    const plan = midtermPlan();
    cleanup();
    renderSidebar({ plan: { ...plan, target: { ...plan.target, kind: "course", date: null } } });
    expect(rail(4)).not.toContain("before:content-"); // no exam: the rail ends at the last session
  });

  it("no boxes and no mark (owner, 2026-12-06): the raised row is the expanded one; a hover only darkens the ink", () => {
    renderSidebar();
    const list = screen.getByRole("list", { name: "Sessions" });
    expect((list.parentElement as HTMLElement).querySelector(".bg-brand-forest.w-0\\.5")).toBeNull(); // the old edge bar is gone
    expect(screen.getByTestId("plan-sidebar-session-3").className).not.toMatch(/bg-bg-panel|shadow|\bborder\b/);
    for (const row of screen.getAllByTestId(/^plan-sidebar-open-/)) expect(row.className).not.toMatch(/hover:bg-|bg-bg-soft/);
  });

  it("a concept the graph has no name for is left out of the dots, the count and the list, never a stand-in", () => {
    const plan = midtermPlan();
    plan.sessions[3] = { ...plan.sessions[3], concept_ids: ["c-trees", "c-gone"] };
    plan.sessions[0] = { ...plan.sessions[0], concept_ids: ["c-bigo", "c-gone"] };
    renderSidebar({ plan, nameOf: (id) => (id === "c-gone" ? "" : nameOf(id)), sessionIndex: 1, live: false });
    const four = screen.getByTestId("plan-sidebar-session-4");
    expect(four.textContent).toContain("1 concept");
    expect(within(four).getByTestId("plan-sidebar-dots").querySelectorAll("[data-level]")).toHaveLength(1);
    const one = within(screen.getByTestId("plan-sidebar-session-1")).getByRole("list", { name: "Session 1’s concepts" });
    expect(within(one).getAllByRole("listitem")).toHaveLength(1);
    expect(one.textContent).not.toContain("c-gone");
  });

  it("the raised session lists its concepts, each with its mastery ring and its level in words", () => {
    renderSidebar();
    const rec = screen.getByTestId("tutor-plan-pill-c-rec");
    expect(rec.textContent).toContain("Recursion");
    expect(rec.textContent).toContain("Developing · Now");
    expect(screen.getByTestId("tutor-plan-pill-c-stack").textContent).toContain("Not started");
    expect(screen.getByTestId("tutor-plan-pill-c-lists").textContent).toContain("Getting started");
    expect(screen.getByTestId("tutor-plan-pill-c-bigo").textContent).toContain("Proficient · Done");
    expect(rec.querySelector("svg circle")).toBeTruthy();
    // the ring without its tick (owner, 2026-12-06): "Done" says it in words
    expect(screen.getByTestId("tutor-plan-pill-c-bigo").querySelectorAll("svg")).toHaveLength(1);
  });

  it("today's rows keep the pill ids the journeys read, with their state", () => {
    renderSidebar({ todayRows: [...TODAY.slice(0, 1), { ...TODAY[1], state: "checking" }, ...TODAY.slice(2)] });
    const rec = screen.getByTestId("tutor-plan-pill-c-rec");
    expect(rec.getAttribute("data-state")).toBe("checking");
    expect(rec.getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("tutor-plan-pill-c-bigo").getAttribute("aria-current")).toBeNull();
    expect(rec.textContent).toContain("Developing · Checking");
  });

  it("rows are buttons only when the host takes a click", () => {
    const onRow = vi.fn();
    renderSidebar({ onRow });
    fireEvent.click(screen.getByTestId("plan-sidebar-row-c-stack"));
    expect(onRow).toHaveBeenCalledWith("c-stack");
  });

  it("has no Details (owner, 2026-12-06); under the title, above the sessions, one quiet line: \"2 of 6 concepts ready · Session 3 of 4\"", () => {
    renderSidebar();
    expect(screen.queryByTestId("plan-sidebar-details")).toBeNull();
    expect(screen.queryByText("Details")).toBeNull();
    const foot = screen.getByTestId("plan-sidebar-progress");
    const title = screen.getByRole("heading", { name: "Midterm 1" });
    const sessions = screen.getByRole("list", { name: "Sessions" });
    expect(title.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(foot.compareDocumentPosition(sessions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(foot.textContent).toBe("2 of 6 concepts ready · Session 3 of 4");
    // no ring, bar, dots or legend (owner, 2026-12-06): the session rows' dots already show the concepts
    expect(foot.children).toHaveLength(0);
  });

  it("a plan with no dated target has no exam line", () => {
    const plan = midtermPlan();
    renderSidebar({ plan: { ...plan, target: { ...plan.target, kind: "course", date: null, title: "Whole course" } } });
    expect(screen.queryByTestId("plan-sidebar-exam")).toBeNull();
  });
});

const rail_box = (el: HTMLElement) => /bg-bg-panel|shadow|\bborder-border\b/.test(el.className);

describe("PlanSidebar, folded (board 4)", () => {
  it("is an icon rail: back (named for the Tutor) and today's marks, named; no readiness, no list button, no resize handle", () => {
    const { props, rerender } = renderSidebar({ folded: true });
    expect(screen.getByTestId("plan-sidebar").getAttribute("data-folded")).toBe("true");
    expect(screen.getByTestId("plan-sidebar-back").getAttribute("aria-label")).toBe("Back to Tutor");
    expect(screen.queryByTestId("plan-sidebar-rail-readiness")).toBeNull();
    expect(screen.queryByTestId("plan-sidebar-progress")).toBeNull();
    expect(rail_box(screen.getByTestId("tutor-plan-pill-c-rec"))).toBe(false); // the current one is marked by a bar, not a box
    expect(screen.getByTestId("plan-sidebar-back").textContent).toBe("");
    expect(screen.queryByTestId("plan-sidebar-resize")).toBeNull();
    expect(screen.queryByText("Midterm 1")).toBeNull();
    expect((screen.getByTestId("plan-sidebar").parentElement as HTMLElement).style.width).toBe(`${RAIL_W}px`);
    const rec = screen.getByTestId("tutor-plan-pill-c-rec");
    expect(rec.getAttribute("aria-label")).toBe("Recursion, now");
    expect(rec.getAttribute("aria-current")).toBe("step");
    expect(screen.queryByTestId("plan-sidebar-details")).toBeNull();
    expect(screen.queryByRole("button", { name: /today’s plan/i })).toBeNull();
    rerender(<PlanSidebar {...props} folded={false} />);
    expect(screen.getByTestId("plan-sidebar-back")).toBeTruthy();
  });
});

describe("PlanSidebar, every session a row to click (owner, 2026-12-05)", () => {
  it("a finished session's row opens its conversation", () => {
    const onOpenDone = vi.fn();
    renderSidebar({ onOpenDone });
    const row = screen.getByTestId("plan-sidebar-open-1");
    expect(row.textContent).toContain("done. Open its conversation");
    fireEvent.click(row);
    expect(onOpenDone).toHaveBeenCalledWith(expect.objectContaining({ index: 1, session_id: "s-1" }));
  });

  it("a later session's row is raised to show what it covers, with Start now; today's row goes back", () => {
    const onStart = vi.fn();
    renderSidebar({ onStart, sessionIndex: 3 });
    fireEvent.click(screen.getByTestId("plan-sidebar-open-4"));
    const later = screen.getByTestId("plan-sidebar-session-4");
    expect(later.getAttribute("aria-current")).toBe("step");
    expect(later.getAttribute("data-view")).toBe("preview");
    // today's is a plain row again, marked as today's
    expect(screen.getByTestId("plan-sidebar-session-3").getAttribute("data-state")).toBe("today");
    fireEvent.click(screen.getByTestId("plan-sidebar-start-4"));
    expect(onStart).toHaveBeenCalledWith(4);
    fireEvent.click(screen.getByTestId("plan-sidebar-open-3"));
    expect(screen.getByTestId("plan-sidebar-session-3").getAttribute("data-view")).toBe("live");
    expect(onStart).toHaveBeenCalledOnce(); // back to the live one: nothing started
  });

  it("a finished session's transcript: its row is raised as done; today's row starts (resumes) today's", () => {
    const onStart = vi.fn();
    renderSidebar({ onStart, sessionIndex: 1, live: false });
    const one = screen.getByTestId("plan-sidebar-session-1");
    expect(one.getAttribute("data-view")).toBe("transcript");
    expect(one.textContent).toContain(", done");
    expect(one.textContent).toContain("Proficient");
    expect(one.textContent).toContain("Big-O notation");
    expect(screen.queryByTestId("tutor-plan-pill-c-rec")).toBeNull(); // no live checklist
    fireEvent.click(screen.getByTestId("plan-sidebar-open-3"));
    expect(onStart).toHaveBeenCalledWith(3);
  });
});

describe("PlanSidebar, the Tutor sidebar's width (owner, 2026-12-06)", () => {
  it("is SIDEBAR_W wide, as the Tutor sidebar is, and has no resize handle", () => {
    renderSidebar();
    expect((screen.getByTestId("plan-sidebar").parentElement as HTMLElement).style.width).toBe(`${SIDEBAR_W}px`);
    expect(screen.queryByTestId("plan-sidebar-resize")).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
  });
});

describe("PlanSidebar, no Sessions heading (owner, 2026-12-06)", () => {
  it("the list speaks for itself: no heading, the list keeps its name for screen readers", () => {
    renderSidebar();
    expect(screen.queryByText("Sessions")).toBeNull();
    expect(screen.queryByRole("region", { name: "Sessions" })).toBeNull();
    const list = screen.getByRole("list", { name: "Sessions" });
    expect(list).toContainElement(screen.getByTestId("plan-sidebar-session-1"));
    expect(list).toContainElement(screen.getByTestId("plan-sidebar-session-4"));
  });
});

describe("PlanSidebar, clicking between sessions (owner, 2026-12-06: the bug)", () => {
  it("a later session raised while a transcript was on screen is forgotten for good: it does not come back with that transcript", () => {
    const { props, rerender } = renderSidebar({ sessionIndex: 1, live: false });
    fireEvent.click(screen.getByTestId("plan-sidebar-open-4"));
    expect(screen.getByTestId("plan-sidebar-session-4").dataset.view).toBe("preview");
    // today's session goes on screen, then the finished one again
    rerender(<PlanSidebar {...props} sessionIndex={3} live />);
    rerender(<PlanSidebar {...props} sessionIndex={1} live={false} />);
    expect(screen.getByTestId("plan-sidebar-session-1").dataset.view).toBe("transcript");
    expect(screen.getByTestId("plan-sidebar-session-4").dataset.state).toBe("todo");
  });

  it("the row of the session on screen, under a raised later one, drops the preview and loads nothing", () => {
    const onOpenDone = vi.fn();
    renderSidebar({ sessionIndex: 1, live: false, onOpenDone });
    fireEvent.click(screen.getByTestId("plan-sidebar-open-4"));
    fireEvent.click(screen.getByTestId("plan-sidebar-open-1"));
    expect(onOpenDone).not.toHaveBeenCalled();
    expect(screen.getByTestId("plan-sidebar-session-1").dataset.view).toBe("transcript");
  });
});

describe("PlanSidebar, switching animates (owner, 2026-12-06)", () => {
  const switchToOne = () => {
    const { props, rerender } = renderSidebar();
    rerender(<PlanSidebar {...props} sessionIndex={1} live={false} />);
  };

  it("the old row's concepts fold away as the new row's open", async () => {
    switchToOne();
    expect(within(screen.getByTestId("plan-sidebar-session-1")).getByRole("list", { name: "Session 1’s concepts" })).toBeTruthy();
    // today's checklist is still there, folding away under session 3's row
    expect(screen.getByTestId("tutor-plan-pill-c-rec")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("tutor-plan-pill-c-rec")).toBeNull());
  });

  it("reduced motion: the rows swap at once", () => {
    fx.reduced = true;
    switchToOne();
    expect(screen.queryByTestId("tutor-plan-pill-c-rec")).toBeNull();
    expect(within(screen.getByTestId("plan-sidebar-session-1")).getByRole("list", { name: "Session 1’s concepts" })).toBeTruthy();
  });
});
