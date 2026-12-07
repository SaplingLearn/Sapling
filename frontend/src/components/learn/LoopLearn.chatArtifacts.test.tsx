// @vitest-environment jsdom
/**
 * Artifacts asked for in a conversation, in LoopLearn
 * (docs/design/tutor-artifacts-in-chat.md): a streamed turn's "Making a cheat
 * sheet…", then the "Open beside" card under the reply, which opens the pane
 * on it and is listed under This session; the JSON first turn's card; and,
 * after a reload, the card placed again under the reply it was made for.
 * The harness is LoopLearn.tutorChat.test.tsx's (every loop client mocked).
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
}));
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



import { MADE_ROWS } from "./chat/artifacts/__fixtures__/chatMade";
import type { StreamChatHandlers } from "@/lib/api";

const SHEET = { ...MADE_ROWS[0], course_id: "c1", session_id: "s2" };
const madeSheet = { status: "made", kind: "sheet", label: "Cheat sheet", id: SHEET.id, title: SHEET.title, topic: SHEET.topic, concept: null, row: SHEET };

describe("an artifact asked for in the conversation", () => {
  it("shows Making… while it is made, then its card under the reply, which opens it beside the chat", async () => {
    await resumedTeach();
    let finish!: () => void;
    api.streamLoopChat.mockImplementation(async (_s: string, _u: string, _t: string, h: StreamChatHandlers) => {
      h.onArtifactMaking?.({ kind: "sheet", label: "Cheat sheet" });
      await new Promise<void>((r) => { finish = r; });
      h.onArtifact?.(madeSheet as never);
      h.onToken?.("Your cheat sheet is ready.");
      return { reply: "Your cheat sheet is ready.", phase: "teach", artifact: madeSheet };
    });
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "Make me a cheat sheet on Gradient Descent" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const making = await screen.findByTestId("artifact-making");
    expect(making.dataset.kind).toBe("sheet");
    expect(making.textContent).toContain("Making a cheat sheet\u2026");
    finish();
    const card = await screen.findByTestId(`artifact-card-made:${SHEET.id}`);
    expect(screen.queryByTestId("artifact-making")).toBeNull();
    expect(card.textContent).toContain(SHEET.title);
    expect(card.textContent).toContain("Open beside");
    // under the reply, not at the log's end
    const reply = screen.getByText("Your cheat sheet is ready.");
    expect(reply.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(card);
    const pane = await screen.findByTestId("artifact-pane");
    expect(within(pane).getByTestId("artifact-sheet")).toBeTruthy();
    fireEvent.click(within(pane).getByTestId("artifact-pane-back"));
    expect(within(screen.getByTestId("artifact-group-session")).getByTestId(`artifact-row-made:${SHEET.id}`)).toBeTruthy();
  });

  it("offers a 'which one?' ask's choices as chips; a pick is sent as the student's message", async () => {
    await resumedTeach();
    api.streamLoopChat.mockResolvedValueOnce({ reply: "Which would help?", phase: "teach",
      artifact: { status: "ask", topic: "recursion", choices: [{ kind: "sheet", label: "Cheat sheet" }, { kind: "flashcards", label: "Flashcards" }] } });
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "make me something on recursion" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const chip = await screen.findByTestId("artifact-ask-sheet");
    api.streamLoopChat.mockResolvedValueOnce({ reply: "Done.", phase: "teach" });
    fireEvent.click(chip);
    await waitFor(() => expect(api.streamLoopChat).toHaveBeenLastCalledWith("s2", "u1", "Make me a cheat sheet on recursion", expect.anything()));
    await waitFor(() => expect(screen.queryByTestId("artifact-ask-sheet")).toBeNull());
  });

  it("puts the card back under its reply after a reload", async () => {
    api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [
      { id: "m1", role: "user", content: "Make me a cheat sheet on Gradient Descent", created_at: "2026-12-05T10:00:30+00:00" },
      { id: "m2", role: "assistant", content: "Your cheat sheet is ready.", created_at: "2026-12-05T10:01:05+00:00" },
      { id: "m3", role: "user", content: "thanks", created_at: "2026-12-05T10:02:00+00:00" },
      { id: "m4", role: "assistant", content: "welcome back", created_at: "2026-12-05T10:02:10+00:00" },
    ] });
    made.listArtifacts.mockResolvedValue({ artifacts: [SHEET] });
    await resumedTeach();
    const card = await screen.findByTestId(`artifact-card-made:${SHEET.id}`);
    const reply = screen.getByText("Your cheat sheet is ready.");
    const next = screen.getByText("thanks");
    expect(reply.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
