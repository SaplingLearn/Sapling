// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "user_1", userReady: true }) }));
let flags: Record<string, string> = { graph_mode: "on" };
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags, ready: true }),
  useFlag: (key: string) => flags[key] ?? "off",
}));
vi.mock("@/lib/useActiveSemester", () => ({ useActiveSemester: () => ["", vi.fn(), true] }));
vi.mock("../graph/useGraphSize", () => ({ useGraphSize: () => [() => {}, { w: 1200, h: 800 }] }));

const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
function dueIn(d: number) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(async () => ({ courses: [{ course_id: "c1", course_name: "Intro CS", course_code: "CS 111", color: "#60842c" }] })),
  getGraph: vi.fn(async () => ({
    nodes: [
      { id: "root", concept_name: "Intro CS", subject: "Intro CS", course_id: "c1", is_subject_root: true, mastery_tier: "subject_root", mastery_score: 0 },
      { id: "a", concept_name: "Variables", subject: "Intro CS", course_id: "c1", mastery_tier: "mastered", mastery_score: 0.9, last_studied_at: day(1) },
      { id: "b", concept_name: "Loops", subject: "Intro CS", course_id: "c1", mastery_tier: "learning", mastery_score: 0.5, last_studied_at: day(25) },
      { id: "c", concept_name: "Recursion", subject: "Intro CS", course_id: "c1", mastery_tier: "unexplored", mastery_score: 0 },
    ],
    edges: [
      { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
      { source: "b", target: "c", strength: 0.6, relationship_type: "prerequisite" },
    ],
    stats: {},
  })),
  // The whole calendar: 25 homework rows first, so an exam past the 20th item still shows.
  getAllAssignments: vi.fn(async () => ({
    assignments: [
      ...Array.from({ length: 25 }, (_, i) => ({ id: `hw${i}`, user_id: "user_1", title: `HW ${i}`, course_id: "c1", due_date: dueIn(1), assignment_type: "homework" })),
      { id: "ex1", user_id: "user_1", title: "Final", course_id: "c1", due_date: dueIn(30), assignment_type: "exam" },
      { id: "old", user_id: "user_1", title: "Midterm", course_id: "c1", due_date: dueIn(-10), assignment_type: "exam" },
    ],
  })),
}));

import { GraphModeScreen } from "./GraphModeScreen";

const clov = () => screen.getByTestId("graph-mode-clov-text");

describe("GraphModeScreen", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flags = { graph_mode: "on" };
    push.mockClear();
    replace.mockClear();
  });

  it("sends a student without the flag back to the dashboard", () => {
    flags = {};
    render(<GraphModeScreen />);
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByTestId("graph-mode")).toBeNull();
  });

  it("draws the map and tells Clov about a clicked concept", async () => {
    render(<GraphModeScreen />);
    const loops = await screen.findByRole("button", { name: "Loops, 50%" });
    fireEvent.click(loops);
    expect(clov().textContent).toMatch(/Loops is at 50%/);
  });

  it("routes to a concept through what it still needs", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Recursion, 0%" }));
    fireEvent.click(screen.getByRole("button", { name: "Route here" }));
    expect(screen.getByTestId("graph-mode-route-card").textContent).toMatch(/Route to Recursion.*2 stops/);
    fireEvent.click(within(screen.getByTestId("graph-mode-route-card")).getByRole("button", { name: "Clear" }));
    expect(screen.queryByTestId("graph-mode-route-card")).toBeNull();
  });

  it("what-if says what mastering a concept would open", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    fireEvent.click(screen.getByRole("button", { name: "Loops, 50%" }));
    expect(clov().textContent).toMatch(/If you mastered Loops, 1 concept would open up: Recursion/);
  });

  it("filters the map from the key and opens Learn from a chip", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    const key = screen.getByRole("region", { name: "Key" });
    fireEvent.click(within(key).getByRole("button", { name: /Fading/ }));
    await waitFor(() => expect(clov().textContent).toMatch(/^Fading: Loops/));
    fireEvent.click(screen.getByRole("button", { name: "Review Loops" }));
    expect(push).toHaveBeenCalledWith(expect.stringContaining("/learn?topic=Loops"));
  });

  it("leaves out the tutor chips when Tutor is hidden", async () => {
    flags = { graph_mode: "on", hide_tutor: "on" };
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Recursion, 0%" }));
    expect(screen.queryByRole("button", { name: /^Start Recursion/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Route here" })).toBeTruthy();
  });

  it("finds an upcoming exam anywhere on the calendar, never a past one", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    const lenses = screen.getByRole("region", { name: "Lenses" });
    expect(within(lenses).getByRole("button", { name: /By exam day/ }).textContent).toMatch(/Intro CS Final|CS 111 Final/);
  });
});
