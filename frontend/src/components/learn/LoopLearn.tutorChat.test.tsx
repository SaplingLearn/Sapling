// @vitest-environment jsdom
/**
 * The chat-first Tutor in LoopLearn (port map
 * docs/learning-loop/w8-tutor-chat-port-map.md; the only Tutor since the
 * learning flags' clean swap): the tutor's turns sit in
 * boxes, the session panel's column holds the artifacts pane (full screen
 * hides the conversation, it does not end it), New session and the course
 * page open on one message box, and what is typed starts a session named for
 * it. Every loop client is mocked, as in LoopLearn.tutorV2.test.tsx.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }));
const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => viewport.mobile }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => search.params,
  usePathname: () => "/learn",
  useRouter: () => router,
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true, isAuthenticated: true }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warn: vi.fn(), show: vi.fn() }));
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));
vi.mock("../graph/KnowledgeGraph", () => ({ KnowledgeGraph: () => <div data-testid="kg-stub" /> }));
vi.mock("../DisclaimerModal", () => ({ DisclaimerModal: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const api = vi.hoisted(() => ({
  getCourses: vi.fn(), listLoopSessionsFor: vi.fn(), resumeSession: vi.fn(), getLoopSessionStatus: vi.fn(), getLoopCheckable: vi.fn(),
  startLoopSession: vi.fn(), setLoopGoal: vi.fn(), nextLoopProbe: vi.fn(), answerLoopProbe: vi.fn(),
  getLoopPlan: vi.fn(), approveLoopPlan: vi.fn(), streamLoopChat: vi.fn(), streamLoopCheckAnswer: vi.fn(),
  postLoopAttempt: vi.fn(), requestLoopHint: vi.fn(), requestLoopHintTurn: vi.fn(), closeLoopSession: vi.fn(),
  getGraph: vi.fn(), nextLoopCheck: vi.fn(), submitLoopRating: vi.fn(), reportCheckItem: vi.fn(),
  streamLoopPrequestionAnswer: vi.fn(), postLoopSelfExplain: vi.fn(), getSessions: vi.fn(), getDocuments: vi.fn(),
  getReviewSummary: vi.fn(), submitFeedback: vi.fn(), renameSession: vi.fn(), deleteSession: vi.fn(),
  getFlashcards: vi.fn(), listNotes: vi.fn(), getUpcomingAssignments: vi.fn(), getAllAssignments: vi.fn(), fetchJSON: vi.fn(),
  checkLoopChatConcept: vi.fn(),
}));
const chat = vi.hoisted(() => ({ streamChatStart: vi.fn() }));
vi.mock("@/lib/chatStart", () => chat);
const study = vi.hoisted(() => ({ listGuides: vi.fn(), listAttempts: vi.fn(), getTopicChecklist: vi.fn() }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: study.listGuides }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: study.listAttempts }));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: study.getTopicChecklist }));
const made = vi.hoisted(() => ({ listArtifacts: vi.fn(), listMistakes: vi.fn() }));
vi.mock("./chat/artifacts/api", async (orig) => ({ ...(await orig<typeof import("./chat/artifacts/api")>()), ...made }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...api }));
const flags = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags[key] ?? "off",
  useFlagMap: () => ({ flags, ready: true }),
}));
const retention = vi.hoisted(() => ({ courseIds: [] as string[] }));
vi.mock("@/context/RetentionDueContext", async (orig) => ({
  ...(await orig<typeof import("@/context/RetentionDueContext")>()),
  useRetentionDue: () => ({ due: retention.courseIds.length > 0, courseIds: retention.courseIds, refresh: () => {} }),
}));

import { __resetFeedbackPacingForTests } from "@/lib/feedbackPacing";
import { chatOpens, chatStartOf } from "@/test-utils/chatStart";
import { LoopLearn } from "./LoopLearn";

const course = { course_id: "c1", course_name: "Intro CS", course_code: "CS 101" };
const open = (id: string, phase: string, topic = `t ${id}`) => ({ session_id: id, topic, started_at: "2026-09-21T10:00:00Z", phase });
// A reload lands on the Tutor home (owner, 2026-12-01), so a test that lists
// open sessions opens the newest one by its link (?resume=), as picking it does.
const listed = (sessions: object[], resume: object | null = null) => {
  const rows = sessions as { session_id?: string }[];
  if (resume || !rows[0]?.session_id) return { sessions, resume };
  const wanted = search.params.get("resume");
  if (!wanted) {
    search.params = new URLSearchParams(search.params);
    search.params.set("resume", rows[0].session_id);
    return { sessions, resume: rows[0] };
  }
  return { sessions, resume: rows.find((r) => r.session_id === wanted) ?? null };
};
/** Opens the artifacts pane the way a student does (it starts closed, owner
 *  2026-12-01): the header's Artifacts button. */
function openArtifacts() {
  const toggle = screen.queryByTestId("tutor-panel-toggle");
  if (toggle && toggle.getAttribute("aria-pressed") !== "true") fireEvent.click(toggle);
}

const status = (over: object = {}) => ({ active: true, session_id: "s2", loop_phase: "teach", phase: "teach", check: null, goal: null, diagnosis: null, ...over });
const summary = (flashcard: number, check: number) => ({
  due: { flashcard, check }, in_budget: 0, unservable: 0, paused: 0, budget_min: 20, remaining_budget_s: 1200, retention_target: 0.9,
});


beforeEach(() => {
  viewport.mobile = false;
  retention.courseIds = [];
  for (const key of Object.keys(flags)) delete flags[key];
  search.params = new URLSearchParams();
  Object.values(api).forEach((f) => f.mockReset());
  chat.streamChatStart.mockReset();
  Object.values(toast).forEach((f) => f.mockReset());
  __resetFeedbackPacingForTests();
  localStorage.clear();
  sessionStorage.clear();
  api.getCourses.mockResolvedValue({ courses: [course] });
  api.getLoopCheckable.mockResolvedValue([]); // a chat's Check me concepts (none unless a test says)
  api.getLoopSessionStatus.mockImplementation(async (id: string) => status({ session_id: id }));
  api.getGraph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
  api.getSessions.mockResolvedValue({ sessions: [] });
  api.getDocuments.mockResolvedValue({ documents: [] });
  api.getReviewSummary.mockResolvedValue(summary(0, 0));
  api.submitFeedback.mockResolvedValue({ ok: true });
  api.getFlashcards.mockResolvedValue({ flashcards: [{ id: "f1", topic: "Recursion", course_id: "c1", front: "Base case?", back: "Where it stops." }] });
  api.listNotes.mockResolvedValue({ notes: [] });
  api.getUpcomingAssignments.mockResolvedValue({ assignments: [] });
  api.getAllAssignments.mockResolvedValue({ assignments: [] });
  study.getTopicChecklist.mockResolvedValue({ topics: [] });
  study.listGuides.mockResolvedValue({ guides: [] });
  study.listAttempts.mockResolvedValue({ attempts: [] });
  made.listArtifacts.mockResolvedValue({ artifacts: [] });
  made.listMistakes.mockResolvedValue({ mistakes: [] });
  api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [{ id: "m1", role: "assistant", content: "welcome back", created_at: "" }] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function resumedTeach(topic?: string) {
  api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "teach", topic)]));
  render(<LoopLearn />);
  await screen.findByText("welcome back");
}


describe("the chat-first Tutor — the session", () => {
  it("boxes the tutor's turns and docks the artifacts pane in the panel's place", async () => {
    await resumedTeach();
    expect(screen.getByText("welcome back").closest('[data-testid="tutor-turn"]')).not.toBeNull();
    expect(screen.queryByTestId("loop-rail")).toBeNull();
    expect(screen.queryByTestId("artifact-pane")).toBeNull(); // closed until asked for
    openArtifacts();
    const pane = screen.getByTestId("artifact-pane");
    expect(pane.dataset.wide).toBe("false");
    expect(await within(pane).findByTestId("artifact-row-cards:Recursion")).toBeTruthy();
  });

  it("an artifact full screen keeps the conversation; Hide hands focus to Show", async () => {
    await resumedTeach();
    openArtifacts();
    fireEvent.click(await screen.findByTestId("artifact-row-cards:Recursion"));
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
    expect(screen.getByText("welcome back")).toBeTruthy(); // hidden by the shell's CSS, still mounted
    fireEvent.click(screen.getByTestId("tutor-panel-hide"));
    // it slides shut (Presence), then leaves
    await waitFor(() => expect(screen.queryByTestId("artifact-pane")).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute("data-testid")).toBe("tutor-panel-toggle"));
  });
});

describe("the chat-first Tutor — one way in", () => {
  it("New chat: what is typed is a chat's first message, answered on its start's stream (no goal, no check-in)", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockImplementation(chatOpens("s9", { reply: "Let's start with the base case." }));
    render(<LoopLearn />);
    const box = within(await screen.findByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "Recursion for the midterm" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(chatStartOf(chat.streamChatStart)).toEqual(
      { userId: "u1", courseId: "c1", topic: "Recursion for the midterm", message: "Recursion for the midterm", mode: "", fromNoteId: null }));
    expect(api.startLoopSession).not.toHaveBeenCalled();
    expect(await screen.findByText("Let's start with the base case.")).toBeTruthy();
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
  });

  /** A chat started on a message about Two's Complement; GET /checkable lists `checkable`. */
  const chatOnTwos = async (checkable: string[]) => {
    api.getGraph.mockResolvedValue({
      nodes: [{ id: "n-twos", concept_name: "Two's Complement", course_id: "c1", subject: "Intro CS", mastery_score: 0, mastery_tier: "unexplored" }],
      edges: [], stats: {},
    });
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockImplementation(chatOpens("s9", { reply: "Start from how a sign is stored." }));
    api.getLoopCheckable.mockResolvedValue(checkable);
    render(<LoopLearn />);
    const box = within(await screen.findByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "How does Two's Complement store a negative number?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Start from how a sign is stored.")).toBeTruthy();
    await waitFor(() => expect(api.getLoopCheckable).toHaveBeenCalledWith("s9", "u1")); // the new chat's checkable concepts
    expect(api.getLoopSessionStatus).not.toHaveBeenCalledWith("s9", "u1"); // its own read: no status for them
  };

  it("a chat's first message names its concept: Check me on it (the typed line counts, not only the replies)", async () => {
    await chatOnTwos(["n-twos"]);
    expect((await screen.findByTestId("loop-check-me")).textContent).toBe("Check me on Two's Complement");
  });

  it("a chat about a concept with no check to pose offers no Check me", async () => {
    await chatOnTwos([]);
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
    expect(screen.getByTestId("loop-explain-again")).toBeTruthy(); // the row is there, without the dead button
  });

  it("a race that posed none says so once, and Check me goes", async () => {
    await chatOnTwos(["n-twos"]);
    api.checkLoopChatConcept.mockResolvedValueOnce({ outcome: "no_check", phase: "teach", check: null, node_id: "n-twos", concept_name: "Two's Complement" });
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await waitFor(() => expect(screen.queryByTestId("loop-check-me")).toBeNull());
    expect(api.checkLoopChatConcept).toHaveBeenCalledWith("s9", "u1", "n-twos");
    expect(screen.getByTestId("loop-no-check-note").textContent).toContain("No check questions are ready yet for Two's Complement");
  });

  it("the course page opens on the box and has no second Start button", async () => {
    await resumedTeach();
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    expect(await screen.findByTestId("chat-course")).toBeTruthy();
    expect(screen.getByTestId("chat-home-box")).toBeTruthy();
    expect(screen.queryByTestId("tutor-course-start")).toBeNull();
  });
});
