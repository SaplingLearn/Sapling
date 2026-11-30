// @vitest-environment jsdom
/**
 * The chat-first Tutor's screens (`tutor_chat`; port map
 * docs/learning-loop/w8-tutor-chat-port-map.md): New session and the course
 * page open on one message box, the session panel becomes the artifacts pane.
 * With the flag off each slot renders exactly what LoopLearn rendered before.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flags: Record<string, string> = {};
const push = vi.fn();
vi.mock("@/context/FlagsContext", () => ({ useFlag: (k: string) => flags[k] ?? "off" }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true, username: "Andres Lopez" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../useRetentionNav", () => ({ useStudyNavShown: () => true }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
const api = {
  getUpcomingAssignments: vi.fn(), getFlashcards: vi.fn(), listNotes: vi.fn(), listGuides: vi.fn(), listAttempts: vi.fn(),
};
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  getUpcomingAssignments: (...a: unknown[]) => api.getUpcomingAssignments(...a),
  getFlashcards: (...a: unknown[]) => api.getFlashcards(...a), listNotes: (...a: unknown[]) => api.listNotes(...a) }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: (...a: unknown[]) => api.listGuides(...a) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: (...a: unknown[]) => api.listAttempts(...a) }));
const made = { listArtifacts: vi.fn(), listMistakes: vi.fn() };
vi.mock("./artifacts/api", async (orig) => ({ ...(await orig<typeof import("./artifacts/api")>()),
  listArtifacts: (...a: unknown[]) => made.listArtifacts(...a), listMistakes: (...a: unknown[]) => made.listMistakes(...a) }));

import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { CourseChatSlot, HomeSlot, RailSlot } from "./ChatSlots";
import { CHAT_HOME_COPY } from "./ChatHome";
import { CHAT_COURSE_COPY } from "./ChatCourse";
import { SessionMap } from "../tutor/SessionMap";

beforeEach(() => {
  api.getUpcomingAssignments.mockResolvedValue({ assignments: [] });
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
  for (const k of Object.keys(flags)) delete flags[k];
});

const COURSE = { course_id: "cs", course_name: "Data Structures", course_code: "CS 112", nickname: null } as unknown as EnrolledCourse;
const node = (id: string, name: string, skill: number | null): GraphNode =>
  ({ id, name, mastery_score: skill ?? 0, mastery_tier: skill == null ? "unexplored" : skill >= 0.8 ? "mastered" : skill >= 0.3 ? "learning" : "struggling", skill } as unknown as GraphNode);
const NODES = [node("ar", "Arrays", 0.9), node("st", "Stacks", 0.44), node("ht", "Hash tables", 0.22)];
const EDGES: GraphEdge[] = [{ source: "ar", target: "st", strength: 1, relationship_type: "prerequisite" }, { source: "st", target: "ht", strength: 1, relationship_type: "prerequisite" }];

function home(over: Partial<React.ComponentProps<typeof HomeSlot>> = {}) {
  const props: React.ComponentProps<typeof HomeSlot> = {
    courseName: "Data Structures", continueRow: null, dueCount: 3, dueHref: "/study?due=1", startWith: { id: "ht", name: "Hash tables" },
    busy: false, starting: false, closesCurrent: null, onContinue: vi.fn(), onStart: vi.fn(), onStartWith: vi.fn(), onGoal: vi.fn(), onType: vi.fn(), ...over,
  };
  render(<HomeSlot {...props} />);
  return props;
}

describe("New session", () => {
  it("is TutorHome as before with the flag off", () => {
    home();
    expect(screen.getByTestId("tutor-home")).toBeTruthy();
    expect(screen.queryByTestId("chat-home")).toBeNull();
  });

  it("greets by first name and starts a session named for what is typed", () => {
    flags.tutor_chat = "on";
    const p = home();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(CHAT_HOME_COPY.greeting("Andres"));
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).not.toHaveBeenCalled(); // nothing typed
    fireEvent.change(box, { target: { value: "  recursion for the midterm " } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(p.onType).toHaveBeenCalledWith("recursion for the midterm");
  });

  it("offers New session's own starts under the box", () => {
    flags.tutor_chat = "on";
    const p = home();
    const ids = within(screen.getByTestId("chat-suggestions")).getAllByRole("button").map((b) => b.dataset.testid);
    expect(ids).toEqual(["chat-suggest-concept", "chat-suggest-course", "chat-suggest-goal", "chat-suggest-review"]);
    fireEvent.click(screen.getByTestId("chat-suggest-concept"));
    expect(p.onStartWith).toHaveBeenCalledWith({ id: "ht", name: "Hash tables" });
    fireEvent.click(screen.getByTestId("chat-suggest-review"));
    expect(push).toHaveBeenCalledWith("/study?due=1");
  });

  it("holds every start while busy, and says what a start wraps up", () => {
    flags.tutor_chat = "on";
    const p = home({ busy: true, closesCurrent: "Trees" });
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "trees" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).not.toHaveBeenCalled();
    expect((screen.getByTestId("chat-suggest-course") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(CHAT_HOME_COPY.wrapsUp("Trees"))).toBeTruthy();
  });
});

function course(over: Partial<React.ComponentProps<typeof CourseChatSlot>> = {}) {
  const props: React.ComponentProps<typeof CourseChatSlot> = {
    course: COURSE, edges: EDGES, retentionDue: false, dueCount: 0, dueHref: null, libraryHref: "/library", busy: false,
    sessions: [{ id: "s1", topic: "Stacks", courseId: "cs", startedAt: "2026-11-29T10:00:00Z", open: true }],
    concepts: NODES, materials: [{ id: "d1", file_name: "Lecture 4.pdf" }],
    onOpen: vi.fn(), onAll: vi.fn(), onLearn: vi.fn(), onStartCourse: vi.fn(), onStartGoal: vi.fn(), onType: vi.fn(), ...over,
  };
  render(<CourseChatSlot {...props} />);
  return props;
}

describe("the course page", () => {
  it("is CourseSlot as before with the flag off", async () => {
    course();
    expect(screen.getByTestId("tutor-course-page")).toBeTruthy();
    expect(screen.queryByTestId("chat-course")).toBeNull();
    await act(async () => {});
  });

  it("opens on the box; a ready concept is a tile, not a suggestion again", async () => {
    flags.tutor_chat = "on";
    const p = course();
    expect(screen.getByTestId("chat-home-box")).toBeTruthy();
    const ids = within(screen.getByTestId("chat-suggestions")).getAllByRole("button").map((b) => b.dataset.testid);
    expect(ids).toEqual(["chat-suggest-continue", "chat-suggest-course"]);
    expect(screen.getByText(CHAT_HOME_COPY.wrapsUp("Stacks"))).toBeTruthy();
    fireEvent.click(screen.getByTestId("chat-course-ready-st"));
    expect(p.onLearn).toHaveBeenCalledWith({ id: "st", name: "Stacks" });
    fireEvent.click(screen.getByTestId("chat-suggest-continue"));
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }));
    await screen.findByTestId("chat-course-artifact-tiles");
  });

  it("opens an artifact full screen in the page's place, and closes back to it", async () => {
    flags.tutor_chat = "on";
    course();
    fireEvent.click(await screen.findByTestId("artifact-row-cards:Trees"));
    const pane = screen.getByTestId("artifact-pane");
    expect(pane.dataset.wide).toBe("true");
    expect(screen.queryByTestId("chat-course")).toBeNull();
    expect(screen.queryByTestId("artifact-pane-wide")).toBeNull();
    fireEvent.click(screen.getByTestId("artifact-pane-close"));
    expect(screen.getByTestId("chat-course")).toBeTruthy();
  });

  it("opens a material as an artifact, and lists them all from All artifacts", async () => {
    flags.tutor_chat = "on";
    course();
    fireEvent.click(screen.getByTestId("chat-course-material-d1"));
    expect(screen.getByTestId("artifact-material")).toBeTruthy();
    fireEvent.click(screen.getByTestId("artifact-pane-back"));
    await waitFor(() => expect(within(screen.getByTestId("artifact-list")).getAllByRole("button").length).toBe(2));
  });

  it("lists what the Tutor made and the mistake log beside the course's own", async () => {
    flags.tutor_chat = "on";
    made.listArtifacts.mockResolvedValue({ artifacts: [{ id: "a1", course_id: "cs", session_id: null, kind: "sheet", title: "Stacks sheet",
      topic: "stacks", content: { takeaways: ["LIFO."], columns: [], rows: [], traps: [] }, created_at: "" }] });
    made.listMistakes.mockResolvedValue({ mistakes: [{ id: "q:0", concept: "Stacks", when: null, question: "Pop order?", yours: "A", right: "B", why: null }] });
    course();
    fireEvent.click(await screen.findByTestId("chat-course-artifacts-all"));
    await waitFor(() => expect(screen.getByTestId("artifact-row-made:a1")).toBeTruthy());
    const ids = within(screen.getByTestId("artifact-list")).getAllByRole("button").map((b) => b.dataset.testid);
    expect(ids).toEqual(["artifact-row-cards:Trees", "artifact-row-mistakes", "artifact-row-made:a1", "artifact-row-material:d1"]);
    expect(made.listArtifacts).toHaveBeenCalledWith("u1", "cs");
  });

  it("says what each empty section is for", async () => {
    flags.tutor_chat = "on";
    api.getFlashcards.mockResolvedValue({ flashcards: [] });
    course({ sessions: [], materials: [], concepts: [] });
    expect(screen.getByText(CHAT_COURSE_COPY.noSessions)).toBeTruthy();
    expect(screen.getByText(CHAT_COURSE_COPY.readyNone)).toBeTruthy();
    expect(await screen.findByText(CHAT_COURSE_COPY.noArtifacts)).toBeTruthy();
  });
});

function rail(over: Partial<React.ComponentProps<typeof RailSlot>> = {}) {
  const props: React.ComponentProps<typeof RailSlot> = {
    plan: [{ node_id: "st", concept_name: "Stacks", kind: "learn" }, { node_id: "ht", concept_name: "Hash tables", kind: "learn" }],
    currentNodeId: "st", skills: [{ nodeId: "st", name: "Stacks", score: 0.44 }], dueCount: 0, dueHref: null, treeHref: "/tree",
    showTreeLink: true, onHide: vi.fn(), map: <SessionMap nodes={NODES} edges={EDGES} />,
    courseId: "cs", starting: [], closed: false, materials: [], ...over,
  };
  render(<RailSlot {...props} />);
  return props;
}

describe("the session's panel", () => {
  it("is SessionPanel as before with the flag off", () => {
    rail();
    expect(screen.getByTestId("loop-rail")).toBeTruthy();
    expect(screen.queryByTestId("artifact-pane")).toBeNull();
  });

  it("lists the plan, the map and the course's cards, and hides like the panel", async () => {
    flags.tutor_chat = "on";
    const p = rail();
    await screen.findByTestId("artifact-row-cards:Trees");
    const tiles = within(screen.getByTestId("artifact-list")).getAllByRole("button").map((b) => b.dataset.testid);
    expect(tiles).toEqual(["artifact-row-plan", "artifact-row-cards:Trees", "artifact-row-map"]);
    fireEvent.click(screen.getByTestId("tutor-panel-hide"));
    expect(p.onHide).toHaveBeenCalled();
  });

  it("goes full screen and back", async () => {
    flags.tutor_chat = "on";
    rail();
    fireEvent.click(await screen.findByTestId("artifact-row-plan"));
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("false");
  });
});
