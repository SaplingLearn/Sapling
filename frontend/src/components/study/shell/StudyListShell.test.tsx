// @vitest-environment jsdom
/**
 * The Study list pages' frame: the Study sidebar built the hub's way, with
 * "All concepts" selected; an exam row opens the Study page on that exam; the
 * course picker rewrites `?course=`; the header's back chevron goes to the
 * Study page for the same course; hide_study leaves the sidebar out.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
const nav = vi.hoisted(() => ({ params: "course=c2&concept=n1" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/quiz",
  useSearchParams: () => new URLSearchParams(nav.params),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/useActiveSemester", () => ({ useActiveSemester: () => ["", vi.fn(), true], courseInTerm: () => true }));
vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(),
  getGraph: vi.fn(),
  getAllAssignments: vi.fn(),
  saveAssignments: vi.fn(),
  updateAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
  getFlashcards: vi.fn(async () => ({ flashcards: [] })),
}));
vi.mock("@/lib/studyApi", () => ({
  getStudyDaily: vi.fn(async () => ({ goal_minutes: 30, today: "2026-11-08", days: [] })),
  setStudyDailyGoal: vi.fn(),
}));
vi.mock("@/lib/topicChecklistApi", () => ({
  getTopicChecklist: vi.fn(async () => ({ topics: [], assessment_concepts: {}, needs_refresh: false })),
  refreshTopicChecklist: vi.fn(),
}));
const flags = vi.hoisted(() => ({ map: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: flags.map, ready: true }) }));

import * as api from "@/lib/api";
import type { EnrolledCourse } from "@/lib/api";
import { ToastProvider } from "../../ToastProvider";
import { StudyListShell } from "./StudyListShell";
import { useListShell } from "./useListShell";

const TODAY = new Date(2026, 10, 8, 12);
const COURSES = [
  { course_id: "c1", course_code: "CS101", course_name: "Intro to CS", color: "#2868B0" },
  { course_id: "c2", course_code: "MA225", course_name: "Calculus", color: "#B04A28" },
] as EnrolledCourse[];

function Page() {
  const shell = useListShell({ today: TODAY });
  return (
    <StudyListShell shell={shell} title="Quizzes" meta={shell.label ? `${shell.label} · 3 taken` : null} testId="page">
      <p data-testid="course">{shell.course?.course_id ?? "none"}</p>
    </StudyListShell>
  );
}

const renderPage = () => render(<ToastProvider><Page /></ToastProvider>);
const scopes = async () => within(await screen.findByRole("navigation", { name: "What you are studying for" }));

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  nav.params = "course=c2&concept=n1";
  flags.map = {};
  vi.mocked(api.getCourses).mockResolvedValue({ courses: COURSES } as never);
  vi.mocked(api.getGraph).mockResolvedValue({
    nodes: [{ id: "n1", course_id: "c2", concept_name: "Limits", mastery_tier: "learning", mastery_score: 0.5 }],
    edges: [], stats: {},
  } as never);
  vi.mocked(api.getAllAssignments).mockResolvedValue({
    assignments: [{ id: "x1", user_id: "u1", title: "Midterm", due_date: "2026-11-20", assignment_type: "exam", course_id: "c2" }],
  } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("StudyListShell", () => {
  it("is on the ?course= course, with All concepts selected", async () => {
    renderPage();
    expect((await screen.findByTestId("course")).textContent).toBe("c2");
    const all = await (await scopes()).findByRole("button", { name: /All concepts/ });
    expect(all.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("heading", { level: 1, name: "Study" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Quizzes" })).toBeTruthy();
    expect(screen.getByTestId("study-list-meta").textContent).toBe("MA225 · 3 taken");
  });

  it("an exam row opens the Study page on that exam", async () => {
    renderPage();
    fireEvent.click(await (await scopes()).findByRole("button", { name: /Midterm/ }));
    expect(push).toHaveBeenCalledWith("/study?course=c2&exam=x1");
  });

  it("All concepts stays on the page", async () => {
    renderPage();
    fireEvent.click(await (await scopes()).findByRole("button", { name: /All concepts/ }));
    expect(push).not.toHaveBeenCalled();
  });

  it("the back chevron goes to the Study page for the same course", async () => {
    renderPage();
    await screen.findByTestId("course");
    expect(screen.getByRole("link", { name: "Back to Study" }).getAttribute("href")).toBe("/study?course=c2");
  });

  it("falls back to the first course when ?course= is not one of the student's", async () => {
    nav.params = "course=nope";
    renderPage();
    expect((await screen.findByTestId("course")).textContent).toBe("c1");
  });

  it("picking a course rewrites ?course= and keeps the other params", async () => {
    renderPage();
    await (await scopes()).findByRole("button", { name: /All concepts/ });
    fireEvent.click(screen.getByRole("button", { name: /MA225/ }));
    fireEvent.click(await screen.findByRole("option", { name: /CS101/ }));
    expect(replace).toHaveBeenCalledWith("/quiz?course=c1&concept=n1", { scroll: false });
  });

  it("with the sidebar hidden, the title becomes the h1", async () => {
    try {
      renderPage();
      await (await scopes()).findByRole("button", { name: /All concepts/ });
      fireEvent.click(screen.getByRole("button", { name: "Hide study sidebar" }));
      await waitFor(() => expect(screen.queryByTestId("study-sidebar")).toBeNull());
      expect(screen.getAllByRole("heading", { level: 1 }).map(h => h.textContent)).toEqual(["Quizzes"]);
      // The page stays on its course, its back chevron still there.
      expect(screen.getByTestId("course").textContent).toBe("c2");
      expect(screen.getByRole("link", { name: "Back to Study" })).toBeTruthy();
      fireEvent.click(screen.getByTestId("study-sidebar-show"));
      expect(await screen.findByTestId("study-sidebar")).toBeTruthy();
      expect(screen.getByRole("heading", { level: 2, name: "Quizzes" })).toBeTruthy();
    } finally {
      window.sessionStorage.clear();
    }
  });

  it("hide_study leaves the sidebar out, and the title becomes the h1", async () => {
    flags.map = { hide_study: "on" };
    renderPage();
    await screen.findByTestId("course");
    expect(screen.queryByTestId("study-sidebar")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Quizzes" })).toBeTruthy();
    // Its back chevron would lead to the hidden Study page.
    expect(screen.queryByRole("link", { name: "Back to Study" })).toBeNull();
  });
});
