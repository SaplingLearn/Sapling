// @vitest-environment jsdom
/**
 * The Study frame's sidebar, the Tutor's kind: a hide button and a reopen in
 * the main column's corner, the student's choice remembered for the tab, an
 * auto-collapse when the frame is too narrow for the sidebar and the main
 * column, a drawer on a phone, and headings that follow whether the sidebar
 * is shown.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { __resetMediaStoresForTests } from "@/lib/useIsMobile";
import type { EnrolledCourse } from "@/lib/api";
import type { StudySidebarProps } from "../StudySidebar";
import { ALL_TAB } from "../hubModel";
import { StudyShell, useShellHeadings } from "./StudyShell";
import { MIN_MAIN_W, SIDEBAR_CHOICE_KEY, SIDEBAR_W, studySideOpen } from "./useStudyLayout";

const COURSES = [
  { course_id: "c1", course_code: "CS101", course_name: "Intro to CS", color: "#2868B0" },
] as EnrolledCourse[];

function sidebar(over: Partial<StudySidebarProps> = {}): StudySidebarProps {
  return {
    courses: COURSES, courseId: "c1", onPickCourse: vi.fn(), courseNote: () => null,
    groups: {
      all: { concepts: 4, count: { ready: 1, total: 4 } },
      exams: [{ id: "x1", title: "Midterm", sub: "Wed, Nov 18", count: { ready: 1, total: 2 }, selectable: true }],
      homework: [{ id: "hw", title: "Lab 5", sub: "Tue, Nov 10", count: null, selectable: false }],
    },
    selectedId: null, onSelect: vi.fn(), onAdd: vi.fn(), onManage: vi.fn(),
    daily: { goal_minutes: 30, today: "2026-11-08", days: [] } as never,
    onSaveGoal: vi.fn(async () => true),
    ...over,
  };
}

/** A page under the shell: a list page's title at the level the shell gives
 *  it, or (`ownTitle` false, the hub) none. */
function Page({ props, ownTitle = true }: { props: StudySidebarProps | null; ownTitle?: boolean }) {
  return (
    <StudyShell sidebar={props} ownTitle={ownTitle}>
      {ownTitle && <Title />}
      <p data-testid="main">main</p>
    </StudyShell>
  );
}
function Title() {
  const { title: H } = useShellHeadings();
  return <H>Quizzes</H>;
}

/** The frame measures `width` px (its first measure, then the observer's). */
function frameWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly cb: (entries: { contentRect: { width: number } }[]) => void) {}
    observe() { this.cb([{ contentRect: { width } }]); }
    unobserve() {}
    disconnect() {}
  });
}

const WIDE = MIN_MAIN_W + SIDEBAR_W + 200;
const NARROW = MIN_MAIN_W + SIDEBAR_W - 1;
const h1s = () => screen.getAllByRole("heading", { level: 1 }).map(h => h.textContent);

beforeEach(() => {
  window.sessionStorage.clear();
  __resetMediaStoresForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  __resetMediaStoresForTests();
});

describe("studySideOpen", () => {
  it("opens while the main column keeps its minimum beside the sidebar; a choice always stands", () => {
    expect(studySideOpen(null, null)).toBe(true);
    expect(studySideOpen(MIN_MAIN_W + SIDEBAR_W, null)).toBe(true);
    expect(studySideOpen(MIN_MAIN_W + SIDEBAR_W - 1, null)).toBe(false);
    expect(studySideOpen(4000, false)).toBe(false);
    expect(studySideOpen(400, true)).toBe(true);
  });
});

describe("StudyShell's sidebar", () => {
  it("is the Tutor's kind: a Study landmark with its head, lists and the goal", () => {
    frameWidth(WIDE);
    render(<Page props={sidebar()} />);
    const nav = screen.getByRole("navigation", { name: "Study" });
    expect(within(nav).getByRole("heading", { level: 1, name: "Study" })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: "Hide study sidebar" })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: /CS101/ }).getAttribute("aria-haspopup")).toBe("listbox");
    expect(within(nav).getByRole("button", { name: "Add an exam or quiz" })).toBeTruthy();
    // The selected row is raised (aria-current), never filled green.
    const all = within(nav).getByTestId(`study-scope-${ALL_TAB}`);
    expect(all.getAttribute("aria-current")).toBe("true");
    expect(all.className).not.toContain("bg-brand-forest");
    expect(within(nav).getByTestId("study-dated-hw").textContent).toBe("Lab 5 · Tue, Nov 10");
    expect(within(nav).getByTestId("daily-goal-compact")).toBeTruthy();
    // Under the sidebar's h1 the page title is an h2.
    expect(h1s()).toEqual(["Study"]);
    expect(screen.getByRole("heading", { level: 2, name: "Quizzes" })).toBeTruthy();
  });

  it("hides, remembers it for the tab, and comes back from the corner", async () => {
    frameWidth(WIDE);
    render(<Page props={sidebar()} />);
    fireEvent.click(screen.getByTestId("study-sidebar-hide"));
    await waitFor(() => expect(screen.queryByTestId("study-sidebar")).toBeNull());
    expect(window.sessionStorage.getItem(SIDEBAR_CHOICE_KEY)).toBe("closed");
    const show = screen.getByTestId("study-sidebar-show");
    expect(show.getAttribute("aria-label")).toBe("Show sidebar");
    expect(show.dataset.placement).toBe("corner");
    expect(document.activeElement).toBe(show);
    expect(h1s()).toEqual(["Quizzes"]);
    expect(screen.getByTestId("main")).toBeTruthy();

    // Another Study page in the same tab opens with it hidden.
    cleanup();
    render(<Page props={sidebar()} />);
    expect(screen.queryByTestId("study-sidebar")).toBeNull();
    fireEvent.click(screen.getByTestId("study-sidebar-show"));
    expect(screen.getByTestId("study-sidebar")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("study-sidebar-hide"));
    expect(window.sessionStorage.getItem(SIDEBAR_CHOICE_KEY)).toBe("open");
  });

  it("collapses on its own in a narrow frame, and a Show there stands", () => {
    frameWidth(NARROW);
    render(<Page props={sidebar()} ownTitle={false} />);
    expect(screen.queryByTestId("study-sidebar")).toBeNull();
    // A page with no title of its own keeps "Study" as its h1.
    expect(h1s()).toEqual(["Study"]);
    fireEvent.click(screen.getByTestId("study-sidebar-show"));
    expect(screen.getByTestId("study-sidebar")).toBeTruthy();
    cleanup();
    render(<Page props={sidebar()} />);
    expect(screen.getByTestId("study-sidebar")).toBeTruthy();
  });

  it("opens the daily goal's dialog from its foot", async () => {
    frameWidth(WIDE);
    render(<Page props={sidebar()} />);
    fireEvent.click(screen.getByTestId("daily-goal-compact"));
    expect(await screen.findByRole("dialog", { name: "Daily goal" })).toBeTruthy();
  });

  it("is a drawer on a phone, opened from the page bar; a pick closes it", async () => {
    frameWidth(400);
    vi.spyOn(window, "matchMedia").mockImplementation((q: string) => ({
      matches: true, media: q, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    }) as MediaQueryList);
    const props = sidebar();
    render(<Page props={props} ownTitle={false} />);
    expect(screen.queryByTestId("study-sidebar")).toBeNull();
    const show = screen.getByTestId("study-sidebar-show");
    expect(show.dataset.placement).toBe("bar");
    // The bar's "Study" is the h1 of a page with no title of its own.
    expect(h1s()).toEqual(["Study"]);
    fireEvent.click(show);
    const drawer = await screen.findByRole("dialog", { name: "Study" });
    // In the drawer, a dialog of its own, its title is an h2.
    expect(within(drawer).getByRole("heading", { level: 2, name: "Study" })).toBeTruthy();
    fireEvent.click(within(drawer).getByTestId("study-scope-x1"));
    expect(props.onSelect).toHaveBeenCalledWith("x1");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Study" })).toBeNull());
  });

  it("leaves the sidebar out with no sidebar props: no reopen, the title is the h1", () => {
    frameWidth(WIDE);
    render(<Page props={null} />);
    expect(screen.queryByTestId("study-sidebar")).toBeNull();
    expect(screen.queryByTestId("study-sidebar-show")).toBeNull();
    expect(h1s()).toEqual(["Quizzes"]);
  });
});
