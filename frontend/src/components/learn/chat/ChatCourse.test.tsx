// @vitest-environment jsdom
/**
 * The course page (board 1, docs/design/tutor-plans/hf-1-course.dc.html): on
 * the left the head (the name and the course pill, always a menu), the plan
 * (or New plan when there is none), the chats and the artifacts; on the right,
 * from the top, the recent concepts (the Study roadmap's column) and the
 * course's files.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "@/components/ToastProvider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true, username: "Andres Lopez" }) }));
const shown = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", async (orig) => ({ ...(await orig<typeof import("@/context/FlagsContext")>()),
  useFlagMap: () => ({ flags: shown.flags, ready: true }), useFlag: (key: string) => shown.flags[key] ?? "off" }));
vi.mock("@/lib/useActiveSemester", async (orig) => ({
  ...(await orig<typeof import("@/lib/useActiveSemester")>()),
  useActiveSemester: () => ["Fall 2025", vi.fn()],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
const api = { getAllAssignments: vi.fn(), getFlashcards: vi.fn(), listNotes: vi.fn(), listGuides: vi.fn(), listAttempts: vi.fn(), listPlans: vi.fn() };
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  getAllAssignments: (...a: unknown[]) => api.getAllAssignments(...a),
  getFlashcards: (...a: unknown[]) => api.getFlashcards(...a), listNotes: (...a: unknown[]) => api.listNotes(...a) }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: (...a: unknown[]) => api.listGuides(...a) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: (...a: unknown[]) => api.listAttempts(...a) }));
vi.mock("@/lib/plans/api", () => ({ listPlans: (...a: unknown[]) => api.listPlans(...a) }));
const made = { listArtifacts: vi.fn(), listMistakes: vi.fn() };
vi.mock("./artifacts/api", async (orig) => ({ ...(await orig<typeof import("./artifacts/api")>()),
  listArtifacts: (...a: unknown[]) => made.listArtifacts(...a), listMistakes: (...a: unknown[]) => made.listMistakes(...a) }));

import type { EnrolledCourse } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { CS112, FIXTURE_TODAY, MIDTERM_CONCEPTS, finishedPlan, midtermPlan, planNodes } from "@/lib/plans/__fixtures__/plans";
import { ChatCourse } from "./ChatCourse";
import { COURSE_PAGE_COPY, chatWhen, endedPlans, sessionChip, sessionHeadline } from "./course/coursePlanCopy";
import { shownConcepts, studied } from "./course/CourseConcepts";
import type { Concept } from "@/components/study/studyModel";

const COURSE = { course_id: CS112, course_name: "Data Structures", course_code: "CS 112", nickname: null } as unknown as EnrolledCourse;
const extra = (id: string, name: string, skill: number | null): GraphNode => planNodes([{ id, name, skill }])[0];
/** Board 1's six plan concepts and three more in the course. */
const NODES = [...planNodes(), extra("c-heaps", "Heaps", 0.5), extra("c-hash", "Hash tables", null), extra("c-sort", "Sorting", null)];

beforeEach(() => {
  vi.clearAllMocks();
  // The boards' "today" (Fri Dec 5 2025): only Date is faked, so promises and timers run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2025, 11, 5, 12));
  api.getAllAssignments.mockResolvedValue({ assignments: [] });
  api.getFlashcards.mockResolvedValue({ flashcards: [{ id: "f1", topic: "Recursion", course_id: CS112, front: "Base case?", back: "Stops it." }] });
  api.listNotes.mockResolvedValue({ notes: [] });
  api.listGuides.mockResolvedValue({ guides: [] });
  api.listAttempts.mockResolvedValue({ attempts: [] });
  api.listPlans.mockResolvedValue([midtermPlan()]);
  made.listArtifacts.mockResolvedValue({ artifacts: [] });
  made.listMistakes.mockResolvedValue({ mistakes: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function course(over: Partial<React.ComponentProps<typeof ChatCourse>> = {}) {
  const props: React.ComponentProps<typeof ChatCourse> = {
    course: COURSE, color: "var(--info)", libraryHref: "/library", busy: false,
    sessions: [{ id: "s1", topic: "Why is my linked list reversal off by one?", courseId: CS112, startedAt: new Date(2025, 11, 3, 10).toISOString(), open: true,
      summaryLine: "You were moving head before saving next." }],
    concepts: NODES, conceptsLoading: false, materials: [{ id: "d1", file_name: "Lecture 4.pdf" }],
    onOpen: vi.fn(), onLearn: vi.fn(), onType: vi.fn(), onAllPlans: vi.fn(), onNewPlan: vi.fn(),
    onStartPlanSession: vi.fn().mockResolvedValue(undefined), ...over,
  };
  // a deck opens in the Flashcards review, which toasts (the app's root provides it)
  render(<ToastProvider><ChatCourse {...props} /></ToastProvider>);
  return props;
}

describe("the course page's head", () => {
  it("titles the page with the course's name and its pill beside it; Show sidebar is not the page's (LoopLearn's corner control)", () => {
    course();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Data Structures");
    expect(screen.getByTestId("chat-course-code").textContent?.trim()).toBe("CS 112");
    expect(screen.queryByRole("button", { name: "Show sidebar" })).toBeNull();
  });

  it("the code is a label, not a menu: the sidebar switches courses (owner, 2026-12-06)", () => {
    course();
    const label = screen.getByTestId("chat-course-code");
    expect(label.tagName).toBe("SPAN");
    expect(screen.queryByRole("button", { name: /Course:/ })).toBeNull();
  });

  it("the head is the left column's: no Library, no New plan; the right column (concepts, files) is beside it, from the top", () => {
    course();
    expect(screen.queryByTestId("chat-course-materials")).toBeNull();
    expect(screen.queryByTestId("plan-new")).toBeNull();
    const head = screen.getByTestId("chat-course-head");
    const [left, right] = Array.from(head.parentElement!.parentElement!.children);
    expect(left).toBe(head.parentElement);
    expect(left.firstElementChild).toBe(head);
    expect(right.tagName).toBe("ASIDE");
    expect(within(right as HTMLElement).getByRole("heading", { name: "Recent concepts" })).toBeTruthy();
    expect(within(right as HTMLElement).getByTestId("chat-course-files")).toBeTruthy();
  });
});

it("shows upcoming Gradescope deadlines and links to an assignment guide", async () => {
  api.getAllAssignments.mockResolvedValue({ assignments: [
    { id: "next", course_id: CS112, semester: "Fall 2025", title: "Homework 8", due_date: "2025-12-08", source: "gradescope" },
    { id: "past", course_id: CS112, title: "Past work", due_date: "2025-12-01" },
  ] });
  course();

  const link = await screen.findByRole("link", { name: "Create study guide for Homework 8" });
  expect(link).toHaveAttribute("href", `/study/guide?course=${CS112}&assignment=next&semester=Fall+2025`);
  expect(screen.getByText("Dec 8, 2025")).toHaveAttribute("datetime", "2025-12-08");
  expect(screen.queryByText("Past work")).toBeNull();
});

describe("the plan", () => {
  it("shows the active plan as board 1 draws it", async () => {
    course();
    const card = await screen.findByTestId("plan-card");
    expect(within(card).getByTestId("plan-title").textContent).toBe("Midterm 1");
    // no session length: nothing in a session times it
    expect(within(card).queryByTestId("plan-line")).toBeNull();
    expect(within(card).getByTestId("plan-today-chip").textContent).toBe("Today · session 3 of 4");
    // no headline over the tiles (it was their names joined), no length
    expect(within(card).queryByRole("heading", { level: 3 })).toBeNull();
    expect(within(card).getByTestId("plan-today").textContent).not.toContain("min");
    expect(within(card).getByTestId("plan-today-concept-c-rec").textContent).toBe("RecursionDeveloping");
    expect(within(card).getByTestId("plan-today-concept-c-stack").textContent).toBe("The call stackNot started");
    expect(within(card).getByTestId("plan-today-concept-c-lists").textContent).toBe("Linked listsGetting started");
    expect(within(card).getByTestId("plan-ready").textContent).toBe("2 of 6concepts ready");
    // the squares carry no legend (they say it); their picture names the counts
    const readiness = within(card).getByTestId("plan-readiness");
    expect(readiness.textContent).toBe("");
    expect(within(readiness).getByRole("img")).toHaveAttribute("aria-label", "Concepts: 2 Proficient, 1 Developing, 1 Getting started, 2 Not started");
    expect(within(card).getAllByTestId("plan-timeline-step")).toHaveLength(5);
    expect(within(card).getByTestId("plan-toward")).toHaveAttribute("aria-label", "Toward the exam");
    expect(card.className).not.toContain("card--hero");
    expect(api.listPlans).toHaveBeenCalledWith("u1", CS112);
  });

  it("Start session 3 is the card's one action: no See today's plan, Edit plan or All plans", async () => {
    const p = course();
    fireEvent.click(await screen.findByTestId("plan-start"));
    expect(p.onStartPlanSession).toHaveBeenCalledWith("plan-midterm1", 3);
    await waitFor(() => expect(screen.getByTestId("plan-start")).toHaveAttribute("aria-disabled", "false"));
    for (const id of ["plan-see-today", "plan-edit", "plan-all"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("says so when the session cannot start", async () => {
    course({ onStartPlanSession: vi.fn().mockRejectedValue(new Error("no")) });
    fireEvent.click(await screen.findByTestId("plan-start"));
    expect((await screen.findByTestId("plan-start-error")).textContent).toBe(COURSE_PAGE_COPY.startFailed(3));
    expect(screen.getByTestId("plan-start-error")).toHaveAttribute("role", "alert");
  });

  it("names the finished plans under the card; each goes to All plans", async () => {
    api.listPlans.mockResolvedValue([midtermPlan(), finishedPlan()]);
    const p = course();
    const line = await screen.findByTestId("plan-finished");
    expect(line.textContent).toContain("1 finished in CS 112:");
    fireEvent.click(within(line).getByText("Quiz 2 · Nov 20"));
    expect(p.onAllPlans).toHaveBeenCalled();
  });

  it("with no plan, offers New plan", async () => {
    api.listPlans.mockResolvedValue([finishedPlan()]);
    const p = course();
    const empty = await screen.findByTestId("plan-empty");
    expect(empty.textContent).toContain(COURSE_PAGE_COPY.noPlanTitle);
    fireEvent.click(within(empty).getByTestId("plan-empty-new"));
    expect(p.onNewPlan).toHaveBeenCalledWith(CS112);
    expect(screen.queryByTestId("plan-card")).toBeNull();
  });

  it("loads, and a failed read says so with Try again", async () => {
    let fail: (e: Error) => void = () => {};
    api.listPlans.mockReturnValueOnce(new Promise((_r, j) => { fail = j; }));
    course();
    expect(screen.getByTestId("plan-loading")).toBeTruthy();
    fail(new Error("down"));
    const failed = await screen.findByTestId("plan-error");
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("plan-card")).toBeTruthy();
    expect(api.listPlans).toHaveBeenCalledTimes(2);
  });

  it("waits for the course's graph before it names the plan's concepts; one the graph lacks is left out, never a stand-in", async () => {
    course({ concepts: [], conceptsLoading: true });
    await waitFor(() => expect(api.listPlans).toHaveBeenCalled());
    expect(screen.getByTestId("plan-loading")).toBeTruthy();
    expect(screen.queryByTestId("plan-card")).toBeNull();
    cleanup();
    course({ concepts: NODES.filter((n) => n.id !== "c-stack") });
    const card = await screen.findByTestId("plan-card");
    expect(within(card).queryByTestId("plan-today-concept-c-stack")).toBeNull();
    expect(within(card).getByTestId("plan-today-concept-c-rec")).toBeTruthy();
    expect(card.textContent).not.toMatch(/A concept/);
  });
});

describe("the chats", () => {
  it("starts a chat named for what is typed", () => {
    const p = course();
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    expect(box.getAttribute("placeholder")).toBe("Ask Clov about CS 112…");
    fireEvent.change(box, { target: { value: "heaps" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(p.onType).toHaveBeenCalledWith("heaps", [], []);
  });

  it("its box has the + over the course's files, and a picked file starts the chat with it", async () => {
    const p = course({ materials: [{ id: "d1", file_name: "Lecture 4.pdf", course_id: CS112 }] });
    const box = screen.getByTestId("chat-home-box");
    fireEvent.click(within(box).getByTestId("tutor-attach"));
    fireEvent.click(await screen.findByTestId("tutor-attach-file-d1"));
    // the Library comes back to this course page (lib/returnTarget.ts)
    expect(screen.getByTestId("tutor-attach-upload").getAttribute("href")).toBe(`/library?return=${encodeURIComponent(`/learn?course=${CS112}&view=course`)}`);
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: "what is in this?" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).toHaveBeenCalledWith("what is in this?", [{ id: "d1", name: "Lecture 4.pdf" }], []);
  });

  it("lists the course's chats with their day and line (no All chats: the sidebar lists them)", () => {
    const p = course();
    const row = screen.getByTestId("chat-course-session-s1");
    expect(row.textContent).toBe("Why is my linked list reversal off by one?2 days agoYou were moving head before saving next.");
    fireEvent.click(row);
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }));
    expect(screen.getByRole("heading", { name: "Previous chats" }).textContent).toBe("Previous chats");
    expect(screen.getByRole("heading", { name: "Start a chat" })).toBeTruthy();
    expect(screen.queryByTestId("chat-course-all-chats")).toBeNull();
  });

  it("lists every session no plan runs (chats, older loop sessions), never a plan's own; its intro says quick checks count", () => {
    const at = new Date(2025, 11, 3, 10).toISOString();
    course({ sessions: [
      { id: "c", topic: "Chat", courseId: CS112, startedAt: at, open: true, kind: "chat" },
      { id: "o", topic: "Older", courseId: CS112, startedAt: at, open: false, kind: "session" },
      { id: "p", topic: "Plan day", courseId: CS112, startedAt: at, open: true, kind: "plan" },
    ] });
    expect(screen.getByTestId("chat-course-session-c")).toBeTruthy();
    expect(screen.getByTestId("chat-course-session-o")).toBeTruthy();
    expect(screen.queryByTestId("chat-course-session-p")).toBeNull();
    expect(COURSE_PAGE_COPY.startChat).toBe("Start a chat");
  });

  it("says when there are none, and when they did not load", () => {
    course({ sessions: [] });
    expect(screen.getByText(COURSE_PAGE_COPY.noChats("CS 112"))).toBeTruthy();
    cleanup();
    const retry = vi.fn();
    course({ onRetrySessions: retry });
    fireEvent.click(within(screen.getByTestId("chat-course-sessions-error")).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
});

describe("the artifacts", () => {
  it("shows them as the Tutor home's tiles in a grid that adds columns; a tile opens in the page's place, and closes back", async () => {
    made.listArtifacts.mockResolvedValue({ artifacts: [{ id: "a1", course_id: CS112, session_id: null, kind: "sheet", title: "Big-O cheat sheet",
      topic: "big-o notation", content: { takeaways: ["Drop constants."], columns: [], rows: [], traps: [] }, created_at: new Date(2025, 11, 1, 9).toISOString() }] });
    course();
    const sheet = await screen.findByTestId("chat-course-artifact-made:a1");
    // the home's tile (ArtifactTile): its kind's miniature, then its title
    expect(within(sheet).getByTestId("artifact-row-made:a1").textContent).toMatch(/Big-O cheat sheet$/);
    expect(screen.getByTestId("chat-course-artifact-rows").className).toContain("auto-fill");
    expect(screen.getByTestId("chat-course-artifact-cards:Recursion").textContent).toContain("Recursion");
    expect(screen.getByTestId("chat-course-all-artifacts").textContent).toBe("All 2");
    fireEvent.click(within(sheet).getByRole("button"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
    expect(screen.queryByTestId("chat-course")).toBeNull();
    fireEvent.click(screen.getByTestId("artifact-pane-close"));
    expect(screen.getByTestId("chat-course")).toBeTruthy();
  });

  it("All N opens them all, the course's material included", async () => {
    course();
    fireEvent.click(await screen.findByTestId("chat-course-all-artifacts"));
    const list = screen.getByTestId("artifact-list");
    expect(within(list).getByTestId("artifact-row-cards:Recursion")).toBeTruthy();
    expect(within(list).getByTestId("artifact-row-material:d1")).toBeTruthy();
  });

  it("says what the section is for while empty", async () => {
    api.getFlashcards.mockResolvedValue({ flashcards: [] });
    course({ onRetryMaterials: vi.fn() });
    expect(await screen.findByText(COURSE_PAGE_COPY.noArtifacts)).toBeTruthy();
    // a failed material read is Course files', never the artifacts'
    expect(within(screen.getByTestId("chat-course-files")).getByTestId("chat-course-materials-error")).toBeTruthy();
  });
});

describe("the course files", () => {
  const FILES = [
    { id: "d1", file_name: "CS112 Lecture 17 - Binary Search Trees.pdf", page_count: 34, category: "slides" },
    { id: "d2", file_name: "Syllabus.pdf", category: "syllabus" },
    { id: "d3", file_name: "notes.txt" },
    ...["d4", "d5", "d6"].map((id) => ({ id, file_name: `${id}.pdf` })),
  ];

  it("lists five, each with its name (whole in the tooltip) and its pages or category; All is the Library", () => {
    course({ materials: FILES });
    const files = screen.getByTestId("chat-course-files");
    expect(within(files).getByRole("heading", { name: COURSE_PAGE_COPY.files })).toBeTruthy();
    expect(within(files).getAllByTestId(/^chat-course-file-d/)).toHaveLength(5);
    const first = screen.getByTestId("chat-course-file-d1");
    expect(first).toHaveAttribute("title", FILES[0].file_name);
    expect(first.textContent).toBe(`${FILES[0].file_name}34 slides`);
    expect(screen.getByTestId("chat-course-file-d2").textContent).toBe("Syllabus.pdfSyllabus");
    expect(screen.getByTestId("chat-course-file-d3").textContent).toBe("notes.txt");
    const all = screen.getByTestId("chat-course-files-all");
    expect(all.getAttribute("href")).toBe(`/library?return=${encodeURIComponent(`/learn?course=${CS112}&view=course`)}`);
    expect(all.textContent?.trim()).toBe("All");
    expect(all).toHaveAttribute("aria-label", COURSE_PAGE_COPY.allFilesLabel);
  });

  it("a file opens in the artifacts pane as the material", () => {
    course({ materials: FILES });
    fireEvent.click(screen.getByTestId("chat-course-file-d2"));
    expect(screen.getByTestId("artifact-material")).toBeTruthy();
    expect(screen.getByTestId("artifact-pane").textContent).toContain("Syllabus.pdf");
  });

  it("while the library is hidden, leaves the files out (they are the Library's)", () => {
    shown.flags = { hide_library: "on" };
    try {
      course({ materials: FILES }); // the Library's link handed in or not
      expect(screen.queryByTestId("chat-course-files")).toBeNull();
      expect(screen.queryByTestId("tutor-attach")).toBeNull(); // nothing to attach: no "+"
      expect(screen.getByRole("complementary", { name: "This course’s concepts" })).toBeTruthy();
    } finally {
      shown.flags = {};
    }
  });

  it("says what it is for while empty, and when the files did not load", () => {
    course({ materials: [] });
    expect(within(screen.getByTestId("chat-course-files")).getByText(COURSE_PAGE_COPY.noFiles)).toBeTruthy();
    cleanup();
    const retry = vi.fn();
    course({ onRetryMaterials: retry });
    fireEvent.click(within(screen.getByTestId("chat-course-materials-error")).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
});

describe("the concepts", () => {
  it("is about the course, never the plan: the five studied most recently, one link to Study", async () => {
    const p = course();
    await screen.findByTestId("plan-card");
    expect(screen.queryByTestId("plan-concepts")).toBeNull();
    const column = screen.getByTestId("chat-course-concepts");
    expect(column.textContent).not.toContain("On Midterm 1");
    expect(within(column).getAllByTestId(/^chat-course-ready-/)).toHaveLength(5);
    const all = screen.getByTestId("chat-course-all-concepts");
    expect(all.textContent?.trim()).toBe("All 9 concepts");
    expect(all.getAttribute("href")).toBe(`/study?course=${CS112}`);
    expect(screen.queryByTestId("chat-course-map")).toBeNull();
    fireEvent.click(screen.getByTestId("chat-course-ready-c-lists"));
    expect(p.onLearn).toHaveBeenCalledWith({ id: "c-lists", name: "Linked lists" });
  });

  it("with no plan, shows the five studied most recently", async () => {
    api.listPlans.mockResolvedValue([]);
    course();
    await screen.findByTestId("plan-empty");
    const column = screen.getByTestId("chat-course-concepts");
    expect(column.textContent).not.toContain("Studied lately");
    expect(within(column).getAllByTestId(/^chat-course-ready-/)).toHaveLength(5);
    expect(screen.getByTestId("chat-course-all-concepts").textContent?.trim()).toBe("All 9 concepts");
    expect(screen.queryByText("Next")).toBeNull();
  });

  it("orders the concepts by when each concept was last studied", () => {
    const c = (id: string, lastStudied: string | null) => ({ id, lastStudied }) as Concept;
    const order = shownConcepts([c("a", null), c("b", "2025-12-01"), c("d", null), c("e", "2025-12-04")]).map((x) => x.id);
    expect(order).toEqual(["e", "b", "a", "d"]);
  });

  it("is not there until a concept has been studied: Course files moves up", () => {
    const unstudied = planNodes(MIDTERM_CONCEPTS.map((c) => ({ ...c, skill: null })));
    // dated by the map but never answered: still Not started, so nothing recent
    const dated = unstudied.map((n) => ({ ...n, last_studied_at: "2025-12-03T10:00:00Z" }));
    for (const concepts of [[], unstudied, dated]) {
      course({ concepts });
      expect(screen.queryByRole("heading", { name: "Recent concepts" })).toBeNull();
      expect(screen.queryByTestId("chat-course-concepts")).toBeNull();
      expect(screen.queryByTestId("chat-course-all-concepts")).toBeNull();
      const aside = screen.getByRole("complementary", { name: "This course’s files" });
      expect(aside.firstElementChild).toBe(screen.getByTestId("chat-course-files"));
      cleanup();
    }
    // one concept with a level (a graded answer) brings it back
    course({ concepts: planNodes(MIDTERM_CONCEPTS.map((c) => ({ ...c, skill: c.id === "c-rec" ? 0.12 : null }))) });
    expect(screen.getByRole("complementary", { name: "This course’s concepts and files" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recent concepts" })).toBeTruthy();
    expect(screen.getByTestId("chat-course-all-concepts").textContent?.trim()).toBe("All 6 concepts");
  });

  it("counts a concept as studied once it has a level above Not started", () => {
    expect(studied({ st: "new" })).toBe(false);
    for (const st of ["review", "progress", "mastered"] as const) expect(studied({ st })).toBe(true);
  });

  it("says when they did not load, studied or not", () => {
    course({ concepts: [], onRetryConcepts: vi.fn() });
    expect(screen.getByTestId("chat-course-concepts-error")).toBeTruthy();
    cleanup();
    const retry = vi.fn();
    course({ onRetryConcepts: retry });
    fireEvent.click(within(screen.getByTestId("chat-course-concepts-error")).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("drops what board 1 has no room for: no due review, no coming up, no course starts", async () => {
    course();
    await screen.findByTestId("plan-card");
    expect(screen.queryByTestId("chat-suggestions")).toBeNull();
    expect(screen.queryByText(/due/i)).toBeNull();
    expect(screen.queryByText("Coming up")).toBeNull();
  });
});

describe("the course page's words", () => {
  it("a session's chip, and its concepts in a line", () => {
    expect(sessionChip({ index: 4, date: "2025-12-08" }, 4, FIXTURE_TODAY)).toBe("Mon Dec 8 · session 4 of 4");
    expect(sessionChip({ index: 1, date: null }, 3, FIXTURE_TODAY)).toBe("Session 1 of 3");
    const name = (id: string) => ({ a: "Big-O notation", b: "The call stack", c: "SQL joins" } as Record<string, string>)[id];
    expect(sessionHeadline({ kind: "learn", concept_ids: ["b", "a"] }, name)).toBe("The call stack and Big-O notation");
    expect(sessionHeadline({ kind: "learn", concept_ids: ["a", "b", "c"] }, name)).toBe("Big-O notation, the call stack, and SQL joins");
    // among Title Case names, a one-word name keeps its capital too
    const tc = (id: string) => ({ v: "Variables and Types", a: "Algorithms", f: "Control Flow" } as Record<string, string>)[id];
    expect(sessionHeadline({ kind: "learn", concept_ids: ["v", "a", "f"] }, tc)).toBe("Variables and Types, Algorithms, and Control Flow");
    // a title-case name keeps its case mid-sentence
    expect(sessionHeadline({ kind: "learn", concept_ids: ["v", "f"] }, (id) => (id === "v" ? "Variables and Types" : "Control Flow"))).toBe("Variables and Types and Control Flow");
    expect(sessionHeadline({ kind: "practice_exam", concept_ids: ["a"] }, name)).toBe("Practice exam");
    // a concept the graph has no name for is left out, never a stand-in
    expect(sessionHeadline({ kind: "learn", concept_ids: ["a", "gone"] }, (id) => name(id) ?? "")).toBe("Big-O notation");
  });

  it("the ended plans and a chat's day", () => {
    expect(endedPlans([midtermPlan(), finishedPlan()], CS112)).toEqual([{ id: "plan-quiz2", label: "Quiz 2 · Nov 20" }]);
    const now = new Date(2025, 11, 5, 12);
    expect(chatWhen(new Date(2025, 11, 5, 8).toISOString(), now)).toBe("Today");
    expect(chatWhen(new Date(2025, 11, 4, 8).toISOString(), now)).toBe("Yesterday");
    expect(chatWhen(new Date(2025, 10, 27, 8).toISOString(), now)).toBe("Last week");
    expect(chatWhen(new Date(2025, 10, 2, 8).toISOString(), now)).toBe("Nov 2");
  });

  it("an ended plan is dated by the student's own day, not the timestamp's UTC date", () => {
    // late in the evening locally: west of UTC its ISO string already reads the next day
    const late = new Date(2025, 10, 20, 23, 30).toISOString();
    expect(endedPlans([{ ...finishedPlan(), ended_at: late }], CS112)[0].label).toBe("Quiz 2 · Nov 20");
  });

  it("one concept is \"All 1 concept\"", () => {
    expect(COURSE_PAGE_COPY.allInStudy(1)).toBe("All 1 concept");
    expect(COURSE_PAGE_COPY.allOnMap(1)).toBe("All 1 concept");
    expect(COURSE_PAGE_COPY.allInStudy(9)).toBe("All 9 concepts");
  });
});
