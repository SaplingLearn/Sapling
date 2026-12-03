// @vitest-environment jsdom
/**
 * The course page (design Chat.dc.html, Course page): the course's head, the
 * box with the course's starts, its sessions and artifacts, and the rail's
 * concepts, coming up and materials.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "@/components/ToastProvider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true, username: "Andres Lopez" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
const api = {
  getUpcomingAssignments: vi.fn(), getAllAssignments: vi.fn(), getFlashcards: vi.fn(), listNotes: vi.fn(), listGuides: vi.fn(), listAttempts: vi.fn(),
};
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  getUpcomingAssignments: (...a: unknown[]) => api.getUpcomingAssignments(...a), getAllAssignments: (...a: unknown[]) => api.getAllAssignments(...a),
  getFlashcards: (...a: unknown[]) => api.getFlashcards(...a), listNotes: (...a: unknown[]) => api.listNotes(...a) }));
vi.mock("@/components/Gradebook/SyllabusUploadFlow", () => ({
  SyllabusUploadFlow: ({ onClose }: { onClose: () => void }) => <button type="button" data-testid="syllabus-flow" onClick={onClose}>flow</button>,
}));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: () => Promise.resolve({ topics: [] }) }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: (...a: unknown[]) => api.listGuides(...a) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: (...a: unknown[]) => api.listAttempts(...a) }));
const made = { listArtifacts: vi.fn(), listMistakes: vi.fn() };
vi.mock("./artifacts/api", async (orig) => ({ ...(await orig<typeof import("./artifacts/api")>()),
  listArtifacts: (...a: unknown[]) => made.listArtifacts(...a), listMistakes: (...a: unknown[]) => made.listMistakes(...a) }));

import type { EnrolledCourse } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { __resetMilestonesForTests } from "../tutor/milestones";
import { CHAT_COURSE_COPY, ChatCourse } from "./ChatCourse";
import { COMING_UP_COPY } from "./course/ComingUpCard";

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

beforeEach(() => {
  __resetMilestonesForTests();
  api.getUpcomingAssignments.mockResolvedValue({ assignments: [] });
  api.getAllAssignments.mockResolvedValue({ assignments: [] });
  api.getFlashcards.mockResolvedValue({ flashcards: [{ id: "c1", topic: "Trees", course_id: "cs", front: "What is a leaf?", back: "No children." }] });
  api.listNotes.mockResolvedValue({ notes: [] });
  api.listGuides.mockResolvedValue({ guides: [] });
  api.listAttempts.mockResolvedValue({ attempts: [] });
  made.listArtifacts.mockResolvedValue({ artifacts: [] });
  made.listMistakes.mockResolvedValue({ mistakes: [] });
});
afterEach(() => {
  cleanup();
  push.mockReset();
});

const COURSE = { course_id: "cs", course_name: "Data Structures", course_code: "CS 112", nickname: null } as unknown as EnrolledCourse;
const node = (id: string, name: string, skill: number | null): GraphNode =>
  ({ id, name, mastery_score: skill ?? 0, mastery_tier: skill == null ? "unexplored" : skill >= 0.8 ? "mastered" : skill >= 0.3 ? "learning" : "struggling", skill } as unknown as GraphNode);
const NODES = [node("tr", "Trees", null), node("st", "Stacks", 0.44), node("ar", "Arrays", 0.9), node("ht", "Hash tables", 0.22)];

function course(over: Partial<React.ComponentProps<typeof ChatCourse>> = {}) {
  const props: React.ComponentProps<typeof ChatCourse> = {
    course: COURSE, color: "#207a5c", dueCount: 0, dueHref: null, libraryHref: "/library", busy: false, onShowSide: null,
    sessions: [{ id: "s1", topic: "Stacks", courseId: "cs", startedAt: new Date().toISOString(), open: true }],
    concepts: NODES, materials: [{ id: "d1", file_name: "Lecture 4 · Stacks.pdf" }],
    onOpen: vi.fn(), onLearn: vi.fn(), onStartGoal: vi.fn(), onType: vi.fn(), ...over,
  };
  // a deck opens in the Flashcards review, which toasts (the app's root provides it)
  render(<ToastProvider><ChatCourse {...props} /></ToastProvider>);
  return props;
}

describe("the course page", () => {
  it("heads with the course's code and name, and shows the sidebar only while it is hidden", () => {
    course();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Data Structures"); // the name is the title
    expect(screen.getByTestId("chat-course-code").textContent).toBe("CS 112"); // the code a line over it
    expect(screen.queryByTestId("chat-course-show-side")).toBeNull();
    cleanup();
    const onShowSide = vi.fn();
    course({ onShowSide });
    fireEvent.click(screen.getByTestId("chat-course-show-side"));
    expect(onShowSide).toHaveBeenCalled();
  });

  it("pins Show sessions in the page's top-left corner, out of the head, so the name does not move", () => {
    course();
    const headBefore = screen.getByTestId("chat-course-head").outerHTML;
    cleanup();
    course({ onShowSide: vi.fn() });
    const show = screen.getByRole("button", { name: "Show sessions" });
    expect(show.dataset.testid).toBe("chat-course-show-side");
    expect(show.textContent).toBe(""); // the icon alone; "Show sessions" is its name
    expect(show.getAttribute("type")).toBe("button");
    const head = screen.getByTestId("chat-course-head");
    expect(head.contains(show)).toBe(false);
    expect(head.outerHTML).toBe(headBefore); // the head is the same with the sidebar hidden
    // a strip with no height, first in the page, stuck to the top of its scroller
    const strip = show.parentElement as HTMLElement;
    expect(strip).toBe(screen.getByTestId("chat-course").firstElementChild);
    expect(strip).toHaveTwStyle({ position: "sticky", top: "0", height: "0" });
    expect(show).toHaveTwStyle({ position: "absolute", top: "12px", left: "12px", backgroundColor: "var(--bg)" });
    // before the title for the keyboard
    expect(show.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("starts a session named for what is typed", () => {
    const p = course();
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    expect(box.getAttribute("placeholder")).toBe(CHAT_COURSE_COPY.placeholder("CS 112"));
    fireEvent.change(box, { target: { value: "heaps" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(p.onType).toHaveBeenCalledWith("heaps");
  });

  it("offers the next exam, the weakest concept, the newest material and what is due", async () => {
    api.getUpcomingAssignments.mockResolvedValue({ assignments: [{ id: "m1", title: "Midterm 1", course_id: "cs", due_date: inDays(9) }] });
    const p = course({ dueCount: 2, dueHref: "/study?due=1" });
    await screen.findByTestId("chat-suggest-prepare");
    const labels = within(screen.getByTestId("chat-suggestions")).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual([CHAT_COURSE_COPY.prepare("Midterm 1"), CHAT_COURSE_COPY.weakest("Hash tables"), "Go over Lecture 4 · Stacks", CHAT_COURSE_COPY.review]);
    fireEvent.click(screen.getByTestId("chat-suggest-prepare"));
    expect(p.onType).toHaveBeenCalledWith(CHAT_COURSE_COPY.helpPrepare("Midterm 1"));
    fireEvent.click(screen.getByTestId("chat-suggest-concept"));
    expect(p.onLearn).toHaveBeenCalledWith(expect.objectContaining({ id: "ht", name: "Hash tables" }));
    fireEvent.click(screen.getByTestId("chat-suggest-review"));
    expect(push).toHaveBeenCalledWith("/study?due=1");
    fireEvent.click(screen.getByTestId("chat-suggest-material"));
    expect(screen.getByTestId("artifact-material")).toBeTruthy();
  });

  it("lists sessions by day, and where the student is, strongest first", async () => {
    const p = course();
    expect(screen.getByTestId("chat-course-session-s1").textContent).toContain("Today");
    fireEvent.click(screen.getByTestId("chat-course-session-s1"));
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }));
    const tiles = screen.getAllByTestId(/^chat-course-ready-/).map((el) => el.dataset.testid);
    expect(tiles).toEqual(["chat-course-ready-ar", "chat-course-ready-st", "chat-course-ready-ht", "chat-course-ready-tr"]);
    fireEvent.click(screen.getByTestId("chat-course-ready-st"));
    expect(p.onLearn).toHaveBeenCalledWith({ id: "st", name: "Stacks" });
    await screen.findByTestId("chat-course-artifact-tiles");
  });

  it("lists what is coming up by its date; a row starts preparing for it", async () => {
    api.getUpcomingAssignments.mockResolvedValue({ assignments: [
      { id: "m1", title: "Midterm 1", course_id: "cs", due_date: inDays(9) },
      { id: "old", title: "Past quiz", course_id: "cs", due_date: inDays(-2) },
      { id: "x", title: "Other course", course_id: "bio", due_date: inDays(3) },
    ] });
    const p = course();
    const row = await screen.findByTestId("chat-course-due-m1");
    expect(screen.queryByTestId("chat-course-due-old")).toBeNull();
    expect(screen.queryByTestId("chat-course-due-x")).toBeNull();
    expect(row.textContent).not.toMatch(/in \d+ days/);
    fireEvent.click(row);
    expect(p.onType).toHaveBeenCalledWith(CHAT_COURSE_COPY.helpPrepare("Midterm 1"));
  });

  it("opens an artifact full screen in the page's place, and closes back to it", async () => {
    course();
    fireEvent.click(await screen.findByTestId("artifact-row-cards:Trees"));
    const pane = screen.getByTestId("artifact-pane");
    expect(pane.dataset.wide).toBe("true");
    expect(screen.queryByTestId("chat-course")).toBeNull();
    fireEvent.click(screen.getByTestId("artifact-pane-close"));
    expect(screen.getByTestId("chat-course")).toBeTruthy();
  });

  it("shows one row of artifact tiles (four where nothing measures); All artifacts has the rest", async () => {
    const topics = ["Trees", "Heaps", "Graphs", "Stacks", "Queues", "Tries", "Sorting"];
    api.getFlashcards.mockResolvedValue({ flashcards: topics.map((topic, k) => ({ id: `c${k}`, topic, course_id: "cs", front: "Q", back: "A" })) });
    course();
    const grid = await screen.findByTestId("chat-course-artifact-tiles");
    expect(within(grid).getAllByRole("button")).toHaveLength(4);
    expect(grid).toHaveTwStyle({ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" });
    fireEvent.click(screen.getByTestId("chat-course-all-artifacts"));
    expect(within(screen.getByTestId("artifact-list")).getAllByTestId(/^artifact-row-cards:/)).toHaveLength(topics.length);
  });

  it("All artifacts opens the pane at its list", async () => {
    course();
    fireEvent.click(await screen.findByTestId("chat-course-all-artifacts"));
    expect(screen.getByTestId("artifact-pane")).toBeTruthy();
    expect(screen.getByTestId("artifact-list")).toBeTruthy();
  });

  it("opens a material as an artifact, beside everything the course holds", async () => {
    made.listArtifacts.mockResolvedValue({ artifacts: [{ id: "a1", course_id: "cs", session_id: null, kind: "sheet", title: "Stacks sheet",
      topic: "stacks", content: { takeaways: ["LIFO."], columns: [], rows: [], traps: [] }, created_at: "" }] });
    course();
    await screen.findByTestId("artifact-row-made:a1");
    fireEvent.click(screen.getByTestId("chat-course-material-d1"));
    expect(screen.getByTestId("artifact-material")).toBeTruthy();
    fireEvent.click(screen.getByTestId("artifact-pane-back"));
    await waitFor(() => expect(within(screen.getByTestId("artifact-list")).getAllByRole("button").length).toBeGreaterThanOrEqual(3));
    expect(made.listArtifacts).toHaveBeenCalledWith("u1", "cs");
  });

  it("says what each empty section is for, and links Upload to the library", async () => {
    api.getFlashcards.mockResolvedValue({ flashcards: [] });
    course({ sessions: [], materials: [], concepts: [] });
    expect(screen.getByText(CHAT_COURSE_COPY.noSessions("CS 112"))).toBeTruthy();
    expect(screen.getByText(CHAT_COURSE_COPY.whereNone)).toBeTruthy();
    expect(screen.getByText(CHAT_COURSE_COPY.noMaterials)).toBeTruthy();
    expect(await screen.findByText(CHAT_COURSE_COPY.noArtifacts)).toBeTruthy();
    expect(await screen.findByText(COMING_UP_COPY.nothingUp)).toBeTruthy();
    expect(screen.getByTestId("chat-course-upload").getAttribute("href")).toBe("/library");
    expect(screen.queryByTestId("chat-suggestions")).toBeNull();
  });

  it("sets Coming up up from the syllabus", () => {
    course();
    expect(screen.queryByTestId("syllabus-flow")).toBeNull();
    fireEvent.click(screen.getByTestId("chat-course-syllabus"));
    fireEvent.click(screen.getByTestId("syllabus-flow"));
    expect(screen.queryByTestId("syllabus-flow")).toBeNull();
  });

  it("shows the catalog blurb, each session's line and each material's page count", () => {
    const sessions = [{ id: "s1", topic: "Stacks", courseId: "cs", startedAt: new Date().toISOString(), open: false,
      summaryLine: "Reached Proficient" }];
    course({
      course: { ...COURSE, description: "Data structures and algorithms in Python. Lists, trees and graphs." },
      sessions,
      materials: [{ id: "d1", file_name: "Lecture 4.pdf", category: "slides", page_count: 14 },
        { id: "d2", file_name: "Reading.pdf", category: "reading", page_count: 1 }, { id: "d3", file_name: "Notes.docx", page_count: null }],
    });
    expect(screen.getByTestId("chat-course-blurb").textContent).toBe("Data structures and algorithms in Python.");
    expect(screen.getByTestId("chat-course-session-s1").textContent).toContain("Reached Proficient");
    expect(screen.getByTestId("chat-course-material-d1").textContent).toContain("14 slides");
    expect(screen.getByTestId("chat-course-material-d2").textContent).toContain("1 page");
    expect(screen.getByTestId("chat-course-material-d3").textContent).toBe("Notes.docx");
  });

  it("shows no blurb for a course with no description", () => {
    course();
    expect(screen.queryByTestId("chat-course-blurb")).toBeNull();
  });
});
