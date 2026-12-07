// @vitest-environment jsdom
// The Tutor sidebar (board 11): Courses, Plans in progress, recent Chats, and nothing else.
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnrolledCourse } from "@/lib/api";
import { CS112, MA242, finishedPlan, midtermPlan } from "@/lib/plans/__fixtures__/plans";
import { TutorSidebar, type SidebarChat, type TutorSidebarProps } from "./TutorSidebar";
import { NEUTRAL_DOT, chatSideWhen, planProgressWords, rowCourseOf, sidebarChats, sidebarPlans } from "./sidebarModel";

afterEach(cleanup);

const course = (id: string, code: string, name: string): EnrolledCourse => ({
  enrollment_id: `e-${id}`, course_id: id, course_code: code, course_name: name, school: "", department: "",
  color: null, nickname: null, node_count: 0, enrolled_at: "2025-09-01", term: "Fall 2025",
});
const COURSES = [{ ...course(CS112, "CS 112", "Data Structures"), color: "#2f6b4f" }, course(MA242, "MA 225", "Multivariable")];

const NOW = new Date();
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const CHATS: SidebarChat[] = [
  { id: "chat-1", title: "Why is my linked list reversal off by one?", courseId: CS112, when: daysAgo(0) },
  { id: "chat-2", title: "Explain the lecture 9 slides", courseId: CS112, when: daysAgo(9) },
  { id: "chat-3", title: "What is a partial derivative, really?", courseId: MA242, when: daysAgo(10) },
];
const EXAM2 = midtermPlan({ id: "plan-exam2", course_id: MA242, target: { ...midtermPlan().target, title: "Exam 2" } });

function renderSidebar(over: Partial<TutorSidebarProps<SidebarChat>> = {}) {
  const props: TutorSidebarProps<SidebarChat> = {
    courses: COURSES, courseId: null, plans: [midtermPlan(), EXAM2, finishedPlan()], chats: CHATS, currentChatId: "chat-1",
    query: "", setQuery: vi.fn(), newDisabled: false, showNew: true,
    onNewPlan: vi.fn(), onNewChat: vi.fn(), onCourse: vi.fn(), onPlan: vi.fn(), onPlans: vi.fn(), onChat: vi.fn(),
    onAllChats: vi.fn(), onHide: vi.fn(), ...over,
  };
  return { props, ...render(<TutorSidebar {...props} />) };
}

describe("TutorSidebar (board 11)", () => {
  it("has the title, New plan (primary) and New chat, and the search", () => {
    const { props } = renderSidebar();
    expect(screen.getByRole("heading", { name: "Tutor" })).toBeTruthy();
    expect(screen.getByTestId("tutor-side-new-plan").className).toContain("btn--primary");
    fireEvent.click(screen.getByTestId("tutor-side-new-plan"));
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    expect(props.onNewPlan).toHaveBeenCalledOnce();
    expect(props.onNewChat).toHaveBeenCalledOnce();
    expect(screen.getByTestId("tutor-session-search").getAttribute("placeholder")).toBe("Search plans and chats");
    fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
    expect(props.onHide).toHaveBeenCalledOnce();
  });

  it("lists the courses with their code and name; the one on screen is current", () => {
    const { props } = renderSidebar({ courseId: CS112 });
    const row = screen.getByTestId(`tutor-course-${CS112}`);
    expect(row.textContent).toBe("CS 112 Data Structures");
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId(`tutor-course-${MA242}`).getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByTestId(`tutor-course-${MA242}`));
    expect(props.onCourse).toHaveBeenCalledWith(MA242);
  });

  it("lists only plans in progress, across courses, with where each stands", () => {
    const { props } = renderSidebar();
    const plans = screen.getByTestId("tutor-side-plans");
    expect(within(plans).queryByTestId(`tutor-side-plan-${finishedPlan().id}`)).toBeNull();
    const midterm = screen.getByTestId("tutor-side-plan-plan-midterm1");
    expect(midterm.textContent).toContain("Midterm 1");
    expect(midterm.textContent).toContain("session 3 of 4");
    expect([...midterm.querySelectorAll("[data-mark]")].map((i) => i.getAttribute("data-mark"))).toEqual(["done", "done", "current", "todo"]);
    expect(screen.getByTestId("tutor-side-plan-plan-exam2").textContent).toContain("session 3 of 4");
    fireEvent.click(midterm);
    expect(props.onPlan).toHaveBeenCalledWith("plan-midterm1");
    fireEvent.click(screen.getByTestId("tutor-side-plans-all"));
    expect(props.onPlans).toHaveBeenCalledOnce();
  });

  it("lists the recent chats with their day; the one on screen is current", () => {
    const { props } = renderSidebar();
    const current = screen.getByTestId("tutor-side-chat-chat-1");
    expect(current.getAttribute("aria-current")).toBe("true");
    expect(current.textContent).toContain("today");
    expect(screen.getByTestId("tutor-side-chat-chat-2").textContent).toContain("last week");
    fireEvent.click(current);
    expect(props.onChat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("tutor-side-chat-chat-3"));
    expect(props.onChat).toHaveBeenCalledWith("chat-3");
    fireEvent.click(screen.getByTestId("tutor-side-chats-all"));
    expect(props.onAllChats).toHaveBeenCalledOnce();
  });

  it("lists an older plan-less session with the chats, wearing the session glyph, not the chat bubble", () => {
    renderSidebar({ chats: [...CHATS, { id: "old-1", title: "Recursion", courseId: CS112, when: daysAgo(2), kind: "session" }] });
    const glyph = (id: string) => screen.getByTestId(`tutor-side-chat-${id}`).querySelector("[data-glyph]")?.getAttribute("data-glyph");
    expect(glyph("old-1")).toBe("session");
    expect(glyph("chat-1")).toBe("chat");
  });

  it("a row's course is a dot at the title line's right end, not its code (owner, 2026-12-05)", () => {
    renderSidebar();
    const row = screen.getByTestId("tutor-side-chat-chat-1");
    const dot = row.querySelector<HTMLElement>("[data-course-dot]")!;
    // the Courses list's colour: its own (CS 112), else the palette's pick by its place (MA 225)
    expect((dot.firstElementChild as HTMLElement).style.getPropertyValue("--dot")).toBe("#2f6b4f");
    const exam2Dot = screen.getByTestId("tutor-side-plan-plan-exam2").querySelector<HTMLElement>("[data-course-dot] > span")!;
    expect(exam2Dot.style.getPropertyValue("--dot")).toBe(screen.getByTestId(`tutor-course-${MA242}`).querySelector<HTMLElement>("span")!.style.getPropertyValue("--dot"));
    // on the title's line, beside the title; the hover names the course
    expect(dot.parentElement!.firstElementChild!.textContent).toBe(CHATS[0].title);
    expect(dot.getAttribute("title")).toBe("CS 112 Data Structures");
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    // the code is gone from sight but said to a screen reader, before the meta line
    const sr = row.querySelector(".sr-only")!;
    expect(sr.textContent).toBe("CS 112 · ");
    expect(sr.parentElement!.textContent).toBe("CS 112 · today");
    // a plan's marks sit on the meta line, under the dot
    const marks = screen.getByTestId("tutor-side-plan-plan-midterm1").querySelector("[data-mark]")!.parentElement!;
    expect(marks.previousElementSibling!.textContent).toContain("session 3 of 4");
  });

  it("a row whose course is not the student's wears the neutral dot and says no course", () => {
    renderSidebar({ chats: [{ id: "legacy", title: "Old chat", courseId: "gone", when: daysAgo(1) }] });
    const row = screen.getByTestId("tutor-side-chat-legacy");
    const dot = row.querySelector<HTMLElement>("[data-course-dot]")!;
    expect((dot.firstElementChild as HTMLElement).style.getPropertyValue("--dot")).toBe(NEUTRAL_DOT);
    expect(dot.getAttribute("title")).toBeNull();
    expect(row.querySelector(".sr-only")).toBeNull();
  });

  it("the glyph sits on the title's first line, at the row's top-left, not centred on the row", () => {
    renderSidebar({ chats: [...CHATS, { id: "old-1", title: "Recursion", courseId: CS112, when: daysAgo(2), kind: "session" }] });
    for (const id of ["tutor-side-chat-chat-1", "tutor-side-chat-old-1", "tutor-side-plan-plan-midterm1"]) {
      const row = screen.getByTestId(id);
      expect(row.className).toContain("items-start");
      expect(row.className).not.toContain("items-center");
      const glyph = row.querySelector<HTMLElement>("[data-glyph]")!;
      expect(row.firstElementChild).toBe(glyph);
      expect(glyph.className).toContain("h-lh");
      expect(row.querySelector("[data-course-dot]")!.className).toContain("h-lh");
    }
    // a course row is one line: it stays centred
    expect(screen.getByTestId(`tutor-course-${CS112}`).className).toContain("items-center");
  });

  it("the section heads' All is the words alone, no icon", () => {
    renderSidebar();
    for (const id of ["tutor-side-plans-all", "tutor-side-chats-all"]) {
      const all = screen.getByTestId(id);
      expect(all.textContent).toBe("All");
      expect(all.querySelector("svg, [aria-hidden]")).toBeNull();
      expect(all.className).toContain("btn--link");
    }
    expect(screen.getByTestId("tutor-side-plans-all").getAttribute("aria-label")).toBe("All plans");
  });

  it("has nothing else: no recents of loop sessions, no Review, no due counts", () => {
    renderSidebar();
    for (const id of ["loop-session-picker", "tutor-side-review", "tutor-side-review-count", "loop-new-session"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.queryByText(/due/i)).toBeNull();
  });

  it("the search filters the plans and the chats, and says when nothing matches", () => {
    renderSidebar({ query: "linked" });
    expect(screen.getByTestId("tutor-side-chat-chat-1")).toBeTruthy();
    expect(screen.queryByTestId("tutor-side-chat-chat-2")).toBeNull();
    expect(within(screen.getByTestId("tutor-side-plans")).getByText("No plans match.")).toBeTruthy();
  });

  it("empty and failed: says so, never a blank list", () => {
    const retry = vi.fn();
    renderSidebar({ plans: [], chats: [], onRetryChats: retry });
    expect(screen.getByText("No plans yet.")).toBeTruthy();
    expect(screen.queryByText("No chats yet.")).toBeNull();
    fireEvent.click(screen.getByTestId("tutor-recents-retry"));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("a phone: no New buttons (the TopBar carries New)", () => {
    renderSidebar({ showNew: false });
    expect(screen.queryByTestId("tutor-side-new-plan")).toBeNull();
    expect(screen.queryByTestId("tutor-side-new-chat")).toBeNull();
  });

  it("chats can be renamed and deleted from their … menu when the host allows it", async () => {
    const onRename = vi.fn();
    const onDelete = vi.fn();
    renderSidebar({ onRename, onDelete });
    const more = screen.getByRole("button", { name: `More for “${CHATS[1].title}”` });
    expect(more).toHaveAttribute("data-testid", "tutor-session-menu-chat-2");
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("tutor-session-rename-chat-2"));
    const field = screen.getByTestId("tutor-session-name-chat-2");
    fireEvent.change(field, { target: { value: "Lecture 9" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith(CHATS[1], "Lecture 9");

    // Delete asks once more: the first pick arms it and keeps the menu open
    fireEvent.pointerDown(screen.getByTestId("tutor-session-menu-chat-2"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("tutor-session-delete-chat-2"));
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByTestId("tutor-session-delete-chat-2");
    expect(confirm).toHaveAccessibleName(/^Confirm delete/);
    fireEvent.click(confirm);
    expect(onDelete).toHaveBeenCalledWith(CHATS[1]);
  });

  it("the … menu sits where the course dot is: the dot hides while the row is hovered, focused or its menu is open", () => {
    renderSidebar({ onRename: vi.fn(), onDelete: vi.fn() });
    const row = screen.getByTestId("tutor-session-row-chat-2");
    const dot = row.querySelector("[data-course-dot]")!;
    for (const c of ["group-hover/row:invisible", "group-focus-within/row:invisible", "group-data-[menu=open]/row:invisible"]) {
      expect(dot.className).toContain(c);
    }
  });
});

describe("sidebarModel", () => {
  it("plans: in progress only, by title", () => {
    expect(sidebarPlans([midtermPlan(), finishedPlan()], "").map((p) => p.id)).toEqual(["plan-midterm1"]);
    expect(sidebarPlans([midtermPlan()], "MID")).toHaveLength(1);
    expect(sidebarPlans([midtermPlan()], "quiz")).toHaveLength(0);
  });

  it("a row's course: the Courses list's colour, its code and name; unknown, the neutral dot", () => {
    expect(rowCourseOf(COURSES, CS112)).toEqual({ color: "#2f6b4f", code: "CS 112", name: "CS 112 Data Structures" });
    expect(rowCourseOf(COURSES, MA242).code).toBe("MA 225");
    // a name the code already says is not repeated in the tooltip
    expect(rowCourseOf([{ ...COURSES[0], course_code: "CAS CS 112", nickname: "CS 112" }], CS112).name).toBe("CAS CS 112");
    expect(rowCourseOf([{ ...COURSES[0], course_code: "" }], CS112)).toMatchObject({ code: "Data Structures", name: "Data Structures" });
    for (const [courses, id] of [[COURSES, "gone"], [COURSES, null], [null, CS112]] as const) {
      expect(rowCourseOf(courses, id)).toEqual({ color: NEUTRAL_DOT, code: "", name: "" });
    }
  });

  it("a plan with every session done says so", () => {
    const plan = midtermPlan();
    expect(planProgressWords({ ...plan, sessions: plan.sessions.map((s) => ({ ...s, state: "done" as const })) })).toBe("4 of 4 done");
  });

  it("chats: at most twelve", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...CHATS[0], id: `c${i}` }));
    expect(sidebarChats(many, "")).toHaveLength(12);
  });

  it("a chat's day reads in the line", () => {
    const now = new Date(2025, 11, 5, 12);
    expect(chatSideWhen("2025-12-05T09:00:00", now)).toBe("today");
    expect(chatSideWhen("2025-12-04T09:00:00", now)).toBe("yesterday");
    expect(chatSideWhen("2025-11-26T09:00:00", now)).toBe("last week");
    expect(chatSideWhen("2025-11-20T09:00:00", now)).toBe("Nov 20");
  });
});
