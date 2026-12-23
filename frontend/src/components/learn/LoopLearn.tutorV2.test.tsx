// @vitest-environment jsdom
/**
 * Tutor V2 behaviour (PR #866 review): the ?topic= offer, the hide_* nav flags,
 * the phone drawer as a modal, a hint that is loading, the check-in's reason
 * label, a failed chat turn's Retry, the due-review count, failed list reads,
 * Send to tutor's note, the plan in the history, the layout at ~950px, the
 * wrap-up's caption and the "no check question yet" note. Every loop client
 * is mocked, as in LoopLearn.test.tsx, and so is every read the chat-first
 * screens make (New session's box, the course page, the artifacts pane).
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  checkLoopChatConcept: vi.fn(), skipLoopChatCheck: vi.fn(),
}));
const plansApi = vi.hoisted(() => ({
  listPlans: vi.fn(), getPlanOptions: vi.fn(), previewPlan: vi.fn(), createPlan: vi.fn(), patchPlan: vi.fn(), startPlanSession: vi.fn(),
}));
vi.mock("@/lib/plans/api", () => plansApi);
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

import { ApiError, ChatStreamError } from "@/lib/api";
import { __resetFeedbackPacingForTests } from "@/lib/feedbackPacing";
import { markNoteCardShown } from "@/lib/crisisSupport";
import { BANNED_STUDENT_TERMS } from "@/lib/learningCopy";
import { LoopLearn } from "./LoopLearn";
import { PROBE_PHASE_OPENERS } from "./loopHistory";
import crisisFixture from "@/test-utils/crisisSupport.json";
import { chatOpens, chatStartOf } from "@/test-utils/chatStart";
import { midtermPlan, midtermSessions } from "@/lib/plans/__fixtures__/plans";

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

const probeItem = { done: false, check_item_id: "i1", question_hash: "qh", node_id: "n1", format: "free", difficulty: 1, prompt: "What is a base case?", options: null };
const pose = { question_hash: "qh7", format: "free", difficulty: 2, prompt: "Why does it stop?", options: null };
const status = (over: object = {}) => ({ active: true, session_id: "s2", loop_phase: "teach", phase: "teach", check: null, goal: null, diagnosis: null, ...over });
const turn = (over: object = {}) => ({ reply: "ok", graph_update: {}, mastery_changes: [], leak_redacted: false, ...over });
const closeRecord = { summary: "Wrapped up.", self_eval: "What next?", if_then: "", concepts: [], misconceptions: [], model_written: false };
const summary = (flashcard: number, check: number) => ({
  due: { flashcard, check }, in_budget: 0, unservable: 0, paused: 0, budget_min: 20, remaining_budget_s: 1200, retention_target: 0.9,
});
const OPENER = PROBE_PHASE_OPENERS[0];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  viewport.mobile = false;
  retention.courseIds = [];
  for (const key of Object.keys(flags)) delete flags[key];
  search.params = new URLSearchParams();
  Object.values(api).forEach((f) => f.mockReset());
  chat.streamChatStart.mockReset();
  Object.values(plansApi).forEach((f) => f.mockReset());
  plansApi.listPlans.mockResolvedValue([]);
  plansApi.getPlanOptions.mockReturnValue(new Promise(() => {})); // New plan's form waits; the tests read where a start went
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
  api.getFlashcards.mockResolvedValue({ flashcards: [] });
  api.listNotes.mockResolvedValue({ notes: [] });
  api.getUpcomingAssignments.mockResolvedValue({ assignments: [] });
  api.getAllAssignments.mockResolvedValue({ assignments: [] });
  study.listGuides.mockResolvedValue({ guides: [] });
  study.listAttempts.mockResolvedValue({ attempts: [] });
  study.getTopicChecklist.mockResolvedValue({ topics: [] });
  made.listArtifacts.mockResolvedValue({ artifacts: [] });
  made.listMistakes.mockResolvedValue({ mistakes: [] });
  api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [{ id: "m1", role: "assistant", content: "welcome back", created_at: "" }] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The open check's card, if any (an answered one stays in the log as the record). */
const liveCheck = () => screen.queryAllByTestId("loop-check-card").find((c) => c.getAttribute("data-answered") !== "true") ?? null;

async function resumedTeach(topic?: string) {
  api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "teach", topic)]));
  render(<LoopLearn />);
  await screen.findByText("welcome back");
}

async function withCheckItem() {
  api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
  await resumedTeach();
  fireEvent.click(await screen.findByTestId("loop-check-me"));
  await screen.findByTestId("loop-check-prompt");
}

describe("F3 — a ?topic= link never offers to restart the session already on it", () => {
  it("no offer when the open session is on the link's topic", async () => {
    search.params = new URLSearchParams("topic=Recursion");
    await resumedTeach("Recursion");
    await waitFor(() => expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("s2"));
    expect(screen.queryByTestId("loop-topic-offer")).toBeNull();
  });

  it("the session the link itself started is not offered again once it teaches", async () => {
    search.params = new URLSearchParams("topic=Recursion");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER });
    api.nextLoopProbe.mockResolvedValue({ done: true, phase: "plan" });
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 }], order: [] });
    api.approveLoopPlan.mockResolvedValue({ phase: "teach", concept_ids: ["n1"] });
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("loop-plan-approve"));
    await waitFor(() => expect(screen.getByTestId("loop-phase").getAttribute("data-phase")).toBe("teach"));
    expect(screen.queryByTestId("loop-topic-offer")).toBeNull();
  });

  it("still offers it while another topic's session is open", async () => {
    search.params = new URLSearchParams("topic=Recursion");
    await resumedTeach("Sorting");
    expect(await screen.findByTestId("loop-topic-offer")).toBeTruthy();
  });
});

describe("F5 — the hide_study and hide_library nav flags", () => {
  it("hide_study: no link to Study anywhere — budget banner, sidebar, home, wrap-up — and no due read", async () => {
    flags.hide_study = "on";
    retention.courseIds = ["c1"];
    api.streamLoopChat.mockImplementation(async (_s: string, _u: string, _m: string, h: { onBudget?: (b: object) => void }) => {
      h.onBudget?.({ level: "hard", reset_at: new Date(Date.now() + 3_600_000).toISOString(), scope: "daily_usd", session_capped: false });
      throw new Error("Chat stream ended without a done event.");
    });
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    await resumedTeach();
    expect(screen.queryByTestId("tutor-side-review")).toBeNull();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "why?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(await screen.findByTestId("loop-budget-paused")).toBeTruthy();
    expect(screen.queryByTestId("loop-budget-study-link")).toBeNull();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    await screen.findByTestId("loop-close-summary");
    expect(screen.queryByTestId("loop-close-study-link")).toBeNull();
    expect(screen.queryByTestId("loop-close-practice-link")).toBeNull();
    expect(screen.queryByTestId("loop-close-retention-link")).toBeNull();
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    await screen.findByTestId("chat-home");
    expect(screen.queryByTestId("chat-suggest-review")).toBeNull();
    expect(screen.queryAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/study"))).toEqual([]);
    expect(api.getReviewSummary).not.toHaveBeenCalled();
  });

  it("hide_library: no attach button, no source-material link, no Add material", async () => {
    flags.hide_library = "on";
    api.getLoopSessionStatus.mockResolvedValue(status({ goal: { text: "", target_node_ids: ["n1"] }, practice_unavailable_node_ids: ["n1"] }));
    await resumedTeach();
    expect(await screen.findByTestId("loop-practice-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("loop-practice-sources")).toBeNull();
    expect(screen.queryByTestId("tutor-attach")).toBeNull();
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    const page = await screen.findByTestId("chat-course");
    expect(within(page).queryByTestId("chat-course-materials")).toBeNull();
    expect(within(page).queryAllByRole("link").filter((a) => a.getAttribute("href") === "/library")).toEqual([]);
  });

  it("the map (always visible): the phone's Map and the no-course note point at the dashboard", async () => {
    viewport.mobile = true;
    await resumedTeach();
    expect(screen.getByTestId("loop-tree-link").getAttribute("href")).toMatch(/^\/dashboard/);
    cleanup();
    viewport.mobile = false;
    api.getCourses.mockResolvedValue({ courses: [] });
    render(<LoopLearn />);
    expect((await screen.findByTestId("loop-no-course-link")).getAttribute("href")).toBe("/dashboard");
  });

  it("both visible (the default): the links are there", async () => {
    flags.hide_library = "off";
    await resumedTeach();
    // "+" opens the Library picker; its last item is the Library's upload
    fireEvent.click(screen.getByTestId("tutor-attach"));
    const upload = new URL((await screen.findByTestId("tutor-attach-upload")).getAttribute("href") ?? "", "http://x");
    // the Library comes back to this session (lib/returnTarget.ts)
    expect([upload.pathname, upload.searchParams.get("return")?.startsWith("/learn?resume=")]).toEqual(["/library", true]);
  });
});

describe("F6 — the phone's drawer is a modal dialog; Hide hands focus back", () => {
  it("is a dialog that makes the page inert, keeps Tab inside, and returns focus on Hide, Escape or the scrim", async () => {
    viewport.mobile = true;
    await resumedTeach();
    const toggle = screen.getByTestId("tutor-sidebar-show");
    for (const close of ["hide", "escape", "scrim"] as const) {
      fireEvent.click(toggle);
      const drawer = await screen.findByRole("dialog", { name: "Sidebar" });
      expect(drawer.getAttribute("aria-modal")).toBe("true");
      expect(screen.getByTestId("tutor-sidebar-hide")).toHaveFocus(); // the drawer takes focus
      const page = screen.getByTestId("loop-phase").closest("body > *");
      expect(page?.hasAttribute("inert")).toBe(true);
      // Tab past the last control comes back to the first, Shift+Tab the other way
      const controls = Array.from(drawer.querySelectorAll<HTMLElement>("button:not([disabled]), input, a[href]"));
      controls.at(-1)!.focus();
      fireEvent.keyDown(controls.at(-1)!, { key: "Tab" });
      expect(controls[0]).toHaveFocus();
      fireEvent.keyDown(controls[0], { key: "Tab", shiftKey: true });
      expect(controls.at(-1)).toHaveFocus();
      if (close === "hide") fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
      else if (close === "escape") fireEvent.keyDown(controls[0], { key: "Escape" });
      else fireEvent.click(screen.getByTestId("tutor-drawer-scrim"));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(page?.hasAttribute("inert")).toBe(false);
      expect(screen.getByTestId("tutor-sidebar-show")).toHaveFocus();
    }
  });

  it("while the drawer is open, nothing behind it takes focus (modalOpen sees it)", async () => {
    viewport.mobile = true;
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("tutor-sidebar-show"));
    await screen.findByRole("dialog");
    expect(document.querySelector('[aria-modal="true"]')).toBe(screen.getByTestId("tutor-drawer"));
  });

  it("the session panel's Hide moves focus to its Show button, and Show to its Hide", async () => {
    await resumedTeach();
    openArtifacts();
    fireEvent.click(screen.getByTestId("tutor-panel-hide"));
    expect(screen.getByTestId("tutor-panel-toggle")).toHaveFocus();
    // the panel slides shut (Presence), then leaves
    await waitFor(() => expect(screen.queryByTestId("artifact-pane")).toBeNull());
    fireEvent.click(screen.getByTestId("tutor-panel-toggle"));
    expect(screen.getByTestId("tutor-panel-hide")).toHaveFocus();
    fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
    expect(screen.getByTestId("tutor-sidebar-show")).toHaveFocus();
  });
});

describe("Show sidebar: one control, pinned where the sidebar's hide was (owner, 2026-12-05)", () => {
  it("the home, a course page and Plans show the same control in the main column's corner, outside every page", async () => {
    await resumedTeach();
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    await screen.findByTestId("chat-home");
    fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
    const show = await screen.findByTestId("tutor-sidebar-show");
    expect(show.getAttribute("aria-label")).toBe("Show sidebar");
    expect(show.dataset.placement).toBe("corner");
    expect(show.className).toContain("absolute");
    expect(screen.getByTestId("chat-home")).not.toContainElement(show); // not in the page's flow
    const column = show.parentElement;
    fireEvent.click(show);
    await screen.findByTestId("tutor-course-c1");
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    const course = await screen.findByTestId("chat-course");
    fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
    const again = await screen.findByTestId("tutor-sidebar-show");
    expect(screen.getAllByTestId("tutor-sidebar-show")).toHaveLength(1); // the course page has no copy of its own
    expect(course).not.toContainElement(again);
    expect(again.parentElement).toBe(column); // the same place, whatever the page
  });

  it("a session leads its bar with it", async () => {
    await resumedTeach();
    fireEvent.click(screen.getByTestId("tutor-sidebar-hide"));
    const show = await screen.findByTestId("tutor-sidebar-show");
    expect(show.dataset.placement).toBe("bar");
    expect(screen.getByTestId("tutor-topbar").firstElementChild).toBe(show);
  });
});

describe("F7 — a chat message never costs the student a hint", () => {
  it("the composer is held while a hint loads, and the hint lands", async () => {
    const hintTurn = deferred<ReturnType<typeof turn>>();
    api.requestLoopHint.mockResolvedValue({ rung: 1 });
    api.requestLoopHintTurn.mockReturnValue(hintTurn.promise);
    await withCheckItem();
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    await waitFor(() => expect(api.requestLoopHintTurn).toHaveBeenCalled());
    const input = screen.getByTestId("tutor-input") as HTMLTextAreaElement;
    expect(input.disabled).toBe(true);
    await act(async () => { hintTurn.resolve(turn({ reply: "Look at when n reaches zero.", phase: "check" })); });
    expect((await screen.findByTestId("loop-hint-reply")).textContent).toContain("Look at when n reaches zero.");
    expect(input.disabled).toBe(false); // a written check: the composer is its answer box again (a send is graded, never a chat)
    expect(api.streamLoopChat).not.toHaveBeenCalled();
  });

  it("an earned hint whose text failed: Retry earned hint asks for the text only (no chat meanwhile, K06)", async () => {
    api.requestLoopHint.mockResolvedValue({ rung: 2 });
    api.requestLoopHintTurn.mockRejectedValueOnce(new ApiError("unavailable", 503))
      .mockResolvedValueOnce(turn({ phase: "hint", reply: "The hint you earned." }));
    await withCheckItem();
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    await screen.findByRole("button", { name: "Retry hint" });
    fireEvent.click(screen.getByRole("button", { name: "Retry hint" }));
    expect((await screen.findByTestId("loop-hint-reply")).textContent).toContain("The hint you earned.");
    expect(api.requestLoopHint).toHaveBeenCalledTimes(1); // the rung was not asked for (or charged) again
  });
});

describe("Tutor redesign phase 4 — the hint ladder", () => {
  it("each hint taken stays stacked, and the button names the next step", async () => {
    api.requestLoopHint.mockResolvedValueOnce({ rung: 1 }).mockResolvedValueOnce({ rung: 2 });
    api.requestLoopHintTurn
      .mockResolvedValueOnce(turn({ reply: "Look at when n reaches zero.", phase: "check" }))
      .mockResolvedValueOnce(turn({ reply: "What does factorial(0) return?", phase: "check" }));
    await withCheckItem();
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    await waitFor(() => expect(screen.getByTestId("loop-hint-ladder").textContent).toBe("Hint 1. Look at when n reaches zero."));
    expect(screen.getByTestId("loop-hint-button").textContent).toBe("Hint 2");
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    await waitFor(() => expect(screen.getByTestId("loop-hint-ladder").querySelectorAll("li")).toHaveLength(2));
    expect(screen.getByTestId("loop-hint-reply").textContent).toBe("Hint 2. What does factorial(0) return?");
  });

  it("time alone is all a real try lacks: the button counts down, and says why", async () => {
    api.postLoopAttempt.mockResolvedValue({ genuine: true, counted: false, attempts: 1, independent_s: 5, wait_s: 30 });
    api.requestLoopHint.mockResolvedValue({ denied: "no_genuine_attempt" });
    await withCheckItem();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "it stops at zero" } });
    fireEvent.click(screen.getByTestId("loop-hint-button"));
    await waitFor(() => expect(screen.getByTestId("loop-hint-button").textContent).toMatch(/^Hint in 0:(29|30)$/));
    expect(screen.getByTestId("loop-hint-button").getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("loop-hint-denied").textContent).toContain("a little longer");
  });
});

describe("F11a — a failed chat turn offers Retry and gives the message back", () => {
  it("shows an interrupted turn with Retry, restores the composer, and Retry sends it once", async () => {
    api.streamLoopChat
      .mockRejectedValueOnce(new ApiError("upstream unavailable", 503))
      .mockResolvedValueOnce(turn({ reply: "Here is why." }));
    await resumedTeach();
    const input = screen.getByTestId("tutor-input") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "why does it stop?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const retry = await screen.findByTestId("tutor-retry");
    expect(screen.getByTestId("tutor-interrupted")).toBeTruthy();
    await waitFor(() => expect(input.value).toBe("why does it stop?"));
    fireEvent.click(retry);
    await screen.findByText("Here is why.");
    expect(api.streamLoopChat).toHaveBeenCalledTimes(2);
    expect(api.streamLoopChat).toHaveBeenLastCalledWith("s2", "u1", "why does it stop?", expect.any(Object));
    expect(screen.getAllByText("why does it stop?").filter((el) => el.tagName !== "TEXTAREA")).toHaveLength(1);
    expect(screen.queryByTestId("tutor-interrupted")).toBeNull();
    await waitFor(() => expect(input.value).toBe("")); // not sent a second time from the composer
  });

  it("a budget pause gives the message back without a Retry", async () => {
    api.streamLoopChat.mockRejectedValueOnce(Object.assign(new Error(JSON.stringify({ detail: "ai budget reached", reset_at: null })), { status: 429 }));
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "why?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    expect(await screen.findByTestId("loop-budget-paused")).toBeTruthy();
    expect(screen.queryByTestId("tutor-retry")).toBeNull();
  });
});

describe("F11b — nothing in the Tutor is due (tutor-plans-ui rule 2)", () => {
  it("no review count, no Review start, and no review queue read", async () => {
    api.getReviewSummary.mockResolvedValue(summary(2, 1));
    await resumedTeach();
    expect(screen.queryByTestId("tutor-side-review")).toBeNull();
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    await screen.findByTestId("chat-home");
    expect(screen.queryByTestId("chat-suggest-review")).toBeNull();
    expect(api.getReviewSummary).not.toHaveBeenCalled();
  });
});

describe("F11c — a failed read is an error with a retry, never an empty state", () => {
  it("sessions and material that did not load say so, and Try again reads them again", async () => {
    api.getSessions.mockRejectedValue(new Error("down"));
    api.getDocuments.mockRejectedValueOnce(new Error("down"));
    await resumedTeach();
    expect(await screen.findByTestId("tutor-recents-error")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    const page = await screen.findByTestId("chat-course");
    expect(await within(page).findByTestId("chat-course-materials-error")).toBeTruthy();
    expect(page.textContent).not.toContain("No material yet");
    expect(page.textContent).not.toContain("No sessions yet");
    api.getDocuments.mockResolvedValue({ documents: [{ id: "d1", file_name: "Week 3 slides.pptx", course_id: "c1" }] });
    fireEvent.click(within(screen.getByTestId("chat-course-materials-error")).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(page).queryByTestId("chat-course-materials-error")).toBeNull());
    api.getSessions.mockResolvedValue({ sessions: [] });
    const sessionsError = within(page).getByTestId("chat-course-sessions-error");
    fireEvent.click(within(sessionsError).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(page).queryByTestId("chat-course-sessions-error")).toBeNull());
    expect(within(page).getByTestId("chat-course-session-s2")).toBeTruthy(); // the loop's open session
    expect(screen.queryByTestId("tutor-recents-error")).toBeNull();
  });
});

describe("G1 — Send to tutor names its note", () => {
  it("a start on the note's title sends from_note_id; the card beside the session shows over it", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn({ reply: "Let's go through your notes.", crisis_support: crisisFixture, crisis_support_alongside: true })));
    render(<LoopLearn />);
    // a chat whose first message is the note's title (Tutor hierarchy), the note named
    await waitFor(() => expect(chatStartOf(chat.streamChatStart)).toEqual({ userId: "u1", courseId: "c1", topic: "Week 3 notes", message: "Week 3 notes", mode: "", fromNoteId: "note-1" }));
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(await screen.findByText("Let's go through your notes.")).toBeTruthy(); // the chat opened
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("s9");
  });

  it("the card the notetaker just showed does not pop up again", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    markNoteCardShown("note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn({ reply: "Let's go through your notes.", crisis_support: crisisFixture, crisis_support_alongside: true })));
    render(<LoopLearn />);
    expect(await screen.findByText("Let's go through your notes.")).toBeTruthy();
    expect(screen.queryByTestId("crisis-support-card")).toBeNull();
  });

  it("a refused start that carries the card shows it beside the error (crisis-support.md)", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockRejectedValue(new ApiError("Too many requests", 429, { body: { detail: "Too many requests", crisis_support: crisisFixture, crisis_support_alongside: true } }));
    render(<LoopLearn />);
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(await screen.findByTestId("loop-start-error")).toBeTruthy(); // and the start offers its retry
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
  });

  it("a refused start whose card the notetaker just showed does not pop it up again", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    markNoteCardShown("note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    chat.streamChatStart.mockRejectedValue(new ApiError("Too many requests", 429, { body: { detail: "Too many requests", crisis_support: crisisFixture, crisis_support_alongside: true } }));
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-start-error")).toBeTruthy();
    expect(screen.queryByTestId("crisis-support-card")).toBeNull();
  });

  it("a start on any other topic does not name the note", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    await resumedTeach("Sorting");
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn()));
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "Intro CS" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    await waitFor(() => expect(chat.streamChatStart).toHaveBeenCalled());
    expect(chatStartOf(chat.streamChatStart)?.fromNoteId).toBeNull();
  });
});

describe("U2 — the history stays true after the plan is approved", () => {
  const plan = [
    { node_id: "n2", concept_name: "Stacks", kind: "review", p_known: 0.5 },
    { node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 },
  ];

  it("the opener's row shows the approved plan, not the check-in it promised", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER });
    api.nextLoopProbe.mockResolvedValue({ done: true, phase: "plan" });
    api.getLoopPlan.mockResolvedValue({ concepts: plan, order: [] });
    api.approveLoopPlan.mockResolvedValue({ phase: "teach", concept_ids: ["n2", "n1"] });
    search.params = new URLSearchParams("topic=Intro%20CS"); // a plan-less session starts from a ?topic= link
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("loop-plan-approve"));
    const log = await screen.findByTestId("tutor-messages");
    await waitFor(() => expect(log.textContent).toContain("Here's today's plan. What to practise again comes first, then what's new."));
    expect(log.textContent).toContain("1. Stacks — Practice again");
    expect(log.textContent).toContain("2. Recursion — New");
    expect(log.textContent).not.toContain("Welcome!");
  });

  it("a resumed session shows the plan /status reports", async () => {
    api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [
      { id: "m0", role: "assistant", content: OPENER, created_at: "" },
      { id: "m1", role: "assistant", content: "welcome back", created_at: "" },
    ] });
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: { concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new" }], cursor: 0 } }));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("tutor-messages").textContent).toContain("1. Recursion — New"));
    expect(screen.getByTestId("tutor-messages").textContent).not.toContain("Welcome!");
  });

  it("an unknown plan drops the opener rather than describe finished steps", async () => {
    api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [
      { id: "m0", role: "assistant", content: OPENER, created_at: "" },
      { id: "m1", role: "assistant", content: "welcome back", created_at: "" },
    ] });
    await resumedTeach();
    expect(screen.getByTestId("tutor-messages").textContent).not.toContain("Welcome!");
    expect(screen.getByTestId("tutor-messages").textContent).not.toContain("Here's today's plan");
  });

  it("a resumed practice exam session keeps its greeting, its results under it, then the plan", async () => {
    const greeting = "This session is your practice exam: 2 questions on Recursion and Stacks.";
    api.resumeSession.mockResolvedValue({
      session: { id: "s2", practice_exam_results: [{ concept_id: "n1", score: 1, total: 1 }, { concept_id: "n2", score: 0, total: 1 }] },
      messages: [
        { id: "m0", role: "assistant", content: greeting, created_at: "" },
        { id: "m1", role: "assistant", content: "welcome back", created_at: "" },
      ],
    });
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: { concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new" }], cursor: 0 } }));
    await resumedTeach();
    const results = await screen.findByTestId("chat-exam-results");
    expect(results.textContent).toContain("Practice exam done: 1 of 2 right.");
    expect(screen.queryByTestId("chat-exam-next")).toBeNull();
    const log = screen.getByTestId("tutor-messages");
    await waitFor(() => expect(log.textContent).toContain("1. Recursion — New"));
    // greeting, then its results, then the plan, then the teaching
    const text = log.textContent ?? "";
    expect(text.indexOf(greeting)).toBeLessThan(text.indexOf("Practice exam done"));
    expect(text.indexOf("Practice exam done")).toBeLessThan(text.indexOf("1. Recursion — New"));
    expect(text.indexOf("1. Recursion — New")).toBeLessThan(text.indexOf("welcome back"));
  });

  it("K28: a goal session's plan keeps its reasons after a reload (/status sends them)", async () => {
    api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [
      { id: "m0", role: "assistant", content: OPENER, created_at: "" },
      { id: "m1", role: "assistant", content: "welcome back", created_at: "" },
    ] });
    api.getLoopSessionStatus.mockResolvedValue(status({
      goal: { text: "", target_node_ids: ["n2"] },
      approved_plan: { concepts: [
        { node_id: "n1", concept_name: "Binary", kind: "new", reason: "prerequisite" },
        { node_id: "n2", concept_name: "Bitwise", kind: "new", reason: "goal" },
      ], cursor: 0 },
    }));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("tutor-messages").textContent).toContain("1. Binary — Prerequisite for your goal"));
    expect(screen.getByTestId("tutor-messages").textContent).toContain("2. Bitwise — Your selected goal");
  });
});

describe("U5 — the conversation keeps a readable width", () => {
  function stubShellWidth(width: number) {
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: (entries: { contentRect: { width: number } }[]) => void) {}
      observe() { this.cb([{ contentRect: { width } }]); }
      disconnect() {}
    });
  }

  it("about 950px wide: the session panel gives way; the student can still open it", async () => {
    stubShellWidth(950); // under 252 + 440 + 560, over 252 + 560
    await resumedTeach();
    await waitFor(() => expect(screen.queryByTestId("artifact-pane")).toBeNull());
    expect(screen.getByTestId("tutor-sidebar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tutor-panel-toggle"));
    expect(screen.getByTestId("artifact-pane")).toBeTruthy(); // their choice stands
    await waitFor(() => expect(screen.queryByTestId("tutor-sidebar")).toBeNull()); // the sidebar gives way to it (sliding shut)
  });

  it("wide: the sidebar stays open; the artifacts pane waits to be asked for, then both stay", async () => {
    stubShellWidth(1260); // sidebar 252 + panel 440 + the conversation's 560 = 1252
    await resumedTeach();
    expect(screen.queryByTestId("artifact-pane")).toBeNull();
    openArtifacts();
    expect(screen.getByTestId("artifact-pane")).toBeTruthy();
    expect(screen.getByTestId("tutor-sidebar")).toBeTruthy();
  });
});

describe("U8 — the wrap-up has no caption under its list (subtract pass)", () => {
  it.each([
    ["nothing measured: no caption", [], false],
    ["concepts measured: still no caption", [{ node_id: "n1", p_before: 0.3, p_after: 0.6 }], false],
  ] as const)("%s", async (_, concepts, shown) => {
    api.closeLoopSession.mockResolvedValue({ close: { ...closeRecord, concepts }, model_written: false, close_phase: "teach" });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    await screen.findByTestId("loop-close-summary");
    expect(!!screen.queryByTestId("loop-close-moved-caption")).toBe(shown);
  });
});

describe("Tutor redesign phase 4 — the rebuilt wrap-up", () => {
  it("leads with what moved, lists it once, and offers one next step", async () => {
    api.closeLoopSession.mockResolvedValue({
      close: { ...closeRecord, concepts: [{ node_id: "n1", p_before: 0.2, p_after: 0.45 }] }, model_written: false, close_phase: "teach",
    });
    // the lead names the concept off the graph; an unnamed one is never led with as "A concept"
    api.getGraph.mockResolvedValue({ nodes: [{ id: "n1", concept_name: "Recursion", mastery_tier: "struggling", mastery_score: 0.2, is_subject_root: false, subject: "Intro CS", course_id: "c1" }], edges: [], stats: {} });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    const headline = await screen.findByTestId("loop-close-headline");
    expect(headline.textContent).toContain("Recursion moved up to Developing");
    await waitFor(() => expect(headline).toHaveFocus()); // it replaces the lesson (A135)
    expect(screen.queryByTestId("loop-close-retention-link")).toBeNull();
  });
});

describe("Tutor redesign phase 4 — the rebuilt plan", () => {
  it("says where the student starts, labels each concept once, and Change the plan opens the goal editor in place of Edit goal", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "plan")]));
    api.getLoopSessionStatus.mockResolvedValue(status({ loop_phase: "plan", phase: "plan" }));
    api.getLoopPlan.mockResolvedValue({
      concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.35 }], order: [],
      diagnosis: { status: "bracketed", stop_reason: null, skills: [{
        node_id: "n1", status: "bracketed", floor_difficulty: 1, ceiling_difficulty: 2, independent_correct: 1, independent_incorrect: 1,
        independent_observations: 2, observations: 2, tested_difficulties: [1, 2], available_difficulties: [1, 2], contradictory_difficulties: [],
      }] },
      starting: [{ node_id: "n1", p_known: 0.35 }],
    });
    api.getGraph.mockResolvedValue({ nodes: [{ id: "n1", name: "Recursion" }], edges: [], stats: {} });
    render(<LoopLearn />);
    const intro = await screen.findByTestId("loop-plan-intro");
    expect(intro.textContent).toContain("Recursion");
    const goals = screen.getAllByTestId("loop-set-goal");
    expect(goals).toHaveLength(1); // the header's Edit goal steps aside
    expect(goals[0].textContent).toBe("Set goal");
    await waitFor(() => expect((goals[0] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(goals[0]);
    fireEvent.click(await screen.findByTestId("loop-goal-cancel"));
    await waitFor(() => expect(screen.getByTestId("loop-set-goal")).toHaveFocus());
  });
});

describe("Tutor redesign phase 4 — the session panel is the artifacts pane", () => {
  it("lists the approved plan once, and no review queue anywhere", async () => {
    api.getReviewSummary.mockResolvedValue({ due: { flashcard: 4, check: 3 }, new: 0 });
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: { concepts: [
      { node_id: "n1", concept_name: "Recursion", kind: "new" }, { node_id: "n2", concept_name: "Stacks", kind: "review" },
    ], cursor: 0 } }));
    await resumedTeach();
    openArtifacts();
    const panel = await screen.findByTestId("artifact-pane");
    fireEvent.click(await within(panel).findByTestId("artifact-row-plan"));
    const plan = await within(panel).findByTestId("artifact-plan");
    expect(within(plan).getAllByTestId(/^artifact-plan-n/).map((el) => el.getAttribute("data-testid"))).toEqual(["artifact-plan-n1", "artifact-plan-n2"]);
    expect(screen.queryByTestId("tutor-side-review")).toBeNull(); // nothing in the Tutor is due
  });
});

describe("Tutor hierarchy — a chat (board 11)", () => {
  const stacks = { id: "n1", concept_name: "Stacks", mastery_tier: "learning", mastery_score: 0.4, is_subject_root: false, subject: "Intro CS", course_id: "c1" };
  const posed = { outcome: "posed", phase: "check", check: pose, node_id: "n1", concept_name: "Stacks", checks_left: true };
  /** An open chat whose latest turn talks about `said`; GET /checkable says Stacks can be checked. */
  async function resumedChat(
    said = "Stacks are last in, first out.", over: object = { kind: "chat" },
    checkable: string[] | (() => Promise<string[]>) = ["n1"],
  ) {
    api.getGraph.mockResolvedValue({ nodes: [stacks], edges: [], stats: {} });
    api.getLoopCheckable.mockImplementation(typeof checkable === "function" ? checkable : async () => checkable);
    api.getLoopSessionStatus.mockResolvedValue(status({ focus_node_id: null, ...over }));
    api.resumeSession.mockResolvedValue({ session: { id: "s2" }, messages: [{ id: "m1", role: "assistant", content: said, created_at: "" }] });
    api.listLoopSessionsFor.mockResolvedValue(listed([{ ...open("s2", "teach", "Stacks question"), ...over }]));
    render(<LoopLearn />);
    await screen.findByText(said);
  }

  it("New chat's box starts a chat on its message: no check-in, nothing wrapped up, the chat's own bar", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s1", "teach")], open("s1", "teach")));
    search.params = new URLSearchParams("resume=s1");
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn({ reply: "A stack is last in, first out." })));
    render(<LoopLearn />);
    await screen.findByText("welcome back");
    fireEvent.click(screen.getByTestId("tutor-side-new-chat"));
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "How do stacks work?" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(await screen.findByText("A stack is last in, first out.")).toBeTruthy();
    expect(chatStartOf(chat.streamChatStart)?.message).toBe("How do stacks work?");
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
    expect(api.closeLoopSession).not.toHaveBeenCalled(); // a chat wraps nothing up (the open session stays open)
    expect(screen.getByTestId("tutor-topbar").dataset.kind).toBe("chat");
    expect(screen.getByTestId("tutor-session-kind").textContent).toBe("Chat");
    expect(screen.queryByTestId("loop-close-button")).toBeNull();
    expect(screen.getByTestId("tutor-chat-menu")).toBeTruthy();
    expect(screen.getByTestId("tutor-input").getAttribute("placeholder")).toBe("Ask anything…");
    expect(screen.queryByText(/Chat never changes your skill levels/)).toBeNull();
  });

  it("Check me on <concept>: a check as a tutor turn, the composer answers it, and a graded one counts toward it", async () => {
    api.checkLoopChatConcept.mockResolvedValue(posed);
    api.streamLoopCheckAnswer.mockImplementation(async (_s: string, _u: string, _q: string, _a: object, h: { onPhase?: (p: string) => void }) => {
      h.onPhase?.("feedback");
      return turn({ reply: "Right.", phase: "feedback", graded: true, verdict: "correct" });
    });
    await resumedChat();
    const actions = await screen.findByTestId("loop-turn-actions");
    expect(screen.getByTestId("tutor-messages")).toContainElement(actions); // under the turn, not in the composer
    const checkMe = within(actions).getByTestId("loop-check-me");
    expect(checkMe.textContent).toBe("Check me on stacks");
    fireEvent.click(checkMe);
    await screen.findByTestId("loop-check-prompt");
    expect(api.checkLoopChatConcept).toHaveBeenCalledWith("s2", "u1", "n1");
    expect(api.nextLoopCheck).not.toHaveBeenCalled(); // /check/next 409s in a chat
    const box = screen.getByTestId("loop-answer-box");
    expect(box.dataset.graded).toBe("false");
    // the check's quiet label names the concept; the composer, the normal one, names nothing
    expect(box.textContent).not.toContain("Stacks");
    expect(screen.getByRole("heading", { name: /^Check,\s?Stacks$/ })).toBeTruthy();
    expect(screen.getByTestId("tutor-input").getAttribute("placeholder")).toBe("Answer the check…");
    expect(within(box).getByTestId("loop-check-skip")).toBeTruthy();
    const hintButton = within(box).getByTestId("loop-hint-button");
    expect(hintButton.textContent).toBe("Hint"); // its cost is its description, not its text
    expect(hintButton).toHaveAccessibleDescription("Uses half the credit");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "push and pop at one end" } });
    fireEvent.keyDown(screen.getByTestId("tutor-input"), { key: "Enter" }); // Enter sends the answer
    // the answer is the student's message; the verdict sits in the feedback turn, quietly
    const counts = await screen.findByTestId("tutor-quick-check-counts");
    expect(counts).toHaveTextContent("Counts toward Stacks.");
    expect(api.streamLoopCheckAnswer).toHaveBeenCalledTimes(1);
    const feedback = screen.getAllByTestId("tutor-turn").find((t) => t.textContent?.trim().startsWith("Right."))!;
    expect(feedback).toContainElement(screen.getByTestId("loop-verdict"));
    expect(feedback).toContainElement(counts);
    expect(screen.getAllByText("push and pop at one end").some((el) => el.closest('[data-role="user"]'))).toBe(true);
  });

  it("Skip closes the quick check with no grade, and the chat carries on", async () => {
    api.checkLoopChatConcept.mockResolvedValue(posed);
    api.skipLoopChatCheck.mockResolvedValue({ outcome: "skipped", phase: "teach" });
    await resumedChat();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.click(screen.getByTestId("loop-check-skip"));
    await waitFor(() => expect(screen.queryByTestId("loop-answer-box")).toBeNull());
    expect(api.skipLoopChatCheck).toHaveBeenCalledWith("s2", "u1", "qh7");
    expect(api.streamLoopCheckAnswer).not.toHaveBeenCalled();
    expect(liveCheck()).toBeNull();
    expect(screen.getByTestId("loop-check-me")).toBeTruthy();
  });

  it("after the concept's last check, Check me is gone", async () => {
    api.checkLoopChatConcept.mockResolvedValue({ ...posed, checks_left: false });
    api.skipLoopChatCheck.mockResolvedValue({ outcome: "skipped", phase: "teach" });
    await resumedChat();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.click(screen.getByTestId("loop-check-skip"));
    await waitFor(() => expect(screen.queryByTestId("loop-answer-box")).toBeNull());
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
  });

  it("a concept GET /checkable lists no check for offers no Check me", async () => {
    await resumedChat(undefined, { kind: "chat" }, []);
    const actions = await screen.findByTestId("loop-turn-actions");
    expect(within(actions).queryByTestId("loop-check-me")).toBeNull();
    expect(within(actions).getByTestId("loop-explain-again")).toBeTruthy();
  });

  it("Check me waits for its own /checkable read, after the chat's status; the composer does not", async () => {
    const checkable = deferred<string[]>();
    await resumedChat(undefined, undefined, () => checkable.promise);
    await waitFor(() => expect(api.getLoopCheckable).toHaveBeenCalledWith("s2", "u1"));
    const statusRead = api.getLoopSessionStatus.mock.invocationCallOrder.at(-1)!;
    expect(api.getLoopCheckable.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(statusRead);
    await waitFor(() => expect((screen.getByTestId("tutor-input") as HTMLTextAreaElement).disabled).toBe(false));
    expect(within(await screen.findByTestId("loop-turn-actions")).queryByTestId("loop-check-me")).toBeNull();
    await act(async () => { checkable.resolve(["n1"]); });
    expect((await screen.findByTestId("loop-check-me")).textContent).toBe("Check me on stacks");
  });

  it("a /checkable read that fails leaves only Check me hidden: no error, no retry", async () => {
    await resumedChat(undefined, undefined, async () => { throw new ApiError("Practice availability unavailable; retry", 503); });
    await waitFor(() => expect(api.getLoopCheckable).toHaveBeenCalledTimes(1));
    const actions = await screen.findByTestId("loop-turn-actions");
    expect(within(actions).queryByTestId("loop-check-me")).toBeNull();
    expect(within(actions).getByTestId("loop-explain-again")).toBeTruthy();
    expect((screen.getByTestId("tutor-input") as HTMLTextAreaElement).disabled).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
    expect(api.getLoopCheckable).toHaveBeenCalledTimes(1);
  });

  it("a race that left the concept no check says so once, and Check me goes", async () => {
    api.checkLoopChatConcept.mockResolvedValue({ outcome: "no_check", phase: "teach", check: null, node_id: "n1", concept_name: "Stacks" });
    await resumedChat();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await waitFor(() => expect(screen.getByTestId("loop-turn-actions").parentElement?.textContent).toContain("Stacks"));
    expect(liveCheck()).toBeNull();
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
  });

  it("a chat that names no course concept offers no Check me; an older just-ask session is a chat too", async () => {
    await resumedChat("Hello! What would you like to ask?", { ungraded: true });
    const actions = await screen.findByTestId("loop-turn-actions");
    expect(within(actions).queryByTestId("loop-check-me")).toBeNull();
    expect(screen.getByTestId("tutor-topbar").dataset.kind).toBe("chat");
  });

  it("its own artifact is a card that opens beside it, closing hands focus back to the card; Artifacts n opens the list too", async () => {
    made.listArtifacts.mockResolvedValue({ artifacts: [{
      id: "a1", course_id: "c1", session_id: "s2", kind: "sheet", title: "Stacks sheet", topic: "Stacks",
      content: { takeaways: ["Last in, first out."], columns: [], rows: [], traps: [] }, created_at: "",
    }] });
    await resumedChat();
    const toggle = await screen.findByTestId("tutor-panel-toggle"); // a chat counts its artifacts too (phase 2)
    const card = await screen.findByTestId("artifact-card-made:a1");
    expect(card.textContent).toContain("Open beside");
    fireEvent.click(card);
    const pane = await screen.findByTestId("artifact-pane");
    expect(within(pane).getByTestId("artifact-sheet")).toBeTruthy();
    fireEvent.click(within(pane).getByTestId("tutor-panel-hide"));
    await waitFor(() => expect(screen.getByTestId("artifact-card-made:a1")).toHaveFocus());
    await waitFor(() => expect(screen.queryByTestId("artifact-pane")).toBeNull());
    fireEvent.click(toggle);
    expect(within(await screen.findByTestId("artifact-pane")).getByTestId("artifact-list")).toBeTruthy();
  });

  it("its concept on today's plan: the line under the chat starts that plan's session", async () => {
    const plan = midtermPlan({ id: "plan-1", course_id: "c1", sessions: midtermSessions().map((x) => (x.index === 3 ? { ...x, concept_ids: ["n1"] } : x)) });
    plansApi.listPlans.mockResolvedValue([plan]);
    plansApi.startPlanSession.mockResolvedValue({ session_id: "p-s3" });
    await resumedChat();
    expect(await screen.findByTestId("tutor-chat-plan-line")).toHaveTextContent("Stacks is on today’s plan.");
    fireEvent.click(screen.getByTestId("tutor-chat-practice"));
    await waitFor(() => expect(plansApi.startPlanSession).toHaveBeenCalledWith("u1", "plan-1", 3));
  });
});

describe("Tutor hierarchy — a plan session (boards 3, 4, 13)", () => {
  const running = () => midtermPlan({ id: "plan-1", course_id: "c1", sessions: midtermSessions().map((x) => (x.index === 3 ? { ...x, session_id: "s2" } : x)) });

  it("the plan sidebar stands in for the Tutor sidebar (back to the Tutor); the bar is a breadcrumb, course › plan › session", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    await resumedTeach();
    const bar = await screen.findByTestId("tutor-topbar");
    await waitFor(() => expect(bar.dataset.kind).toBe("plan"));
    // beside the open sidebar: CS 101 › Midterm 1, the session for screen readers only, no Plan pill (owner, 2026-12-06)
    await waitFor(() => expect(screen.getByTestId("tutor-session-title").textContent).toBe("Session 3 of 4"));
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("CS 101›Midterm 1Session 3 of 4");
    expect(screen.getByTestId("tutor-session-title").className).toContain("sr-only");
    expect(screen.getByTestId("tutor-crumb-course").textContent).toBe("CS 101");
    expect(screen.queryByTestId("tutor-session-kind")).toBeNull();
    expect(screen.queryByTestId("tutor-sidebar-show")).toBeNull();
    expect(screen.getByTestId("loop-close-button")).toBeTruthy();
    const side = screen.getByTestId("plan-sidebar");
    expect(screen.queryByTestId("tutor-sidebar")).toBeNull();
    expect(side.dataset.folded).toBe("false");
    expect(screen.getByTestId("plan-sidebar-back").textContent).toContain("Tutor");
    // Check me is under the latest turn; the graded check's answer box is the composer
    const actions = screen.getByTestId("loop-turn-actions");
    expect(screen.getByTestId("tutor-messages")).toContainElement(actions);
    fireEvent.click(within(actions).getByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    expect(screen.getByTestId("loop-answer-box").dataset.graded).toBe("true");
    openArtifacts();
    await waitFor(() => expect(screen.getByTestId("plan-sidebar").dataset.folded).toBe("true"));
    // folded to the rail: the same breadcrumb says where you are
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("CS 101›Midterm 1Session 3 of 4");
    fireEvent.click(screen.getByTestId("tutor-crumb-course"));
    await waitFor(() => expect(screen.getByTestId("loop-phase").dataset.view).toBe("course"));
  });

  it("a finished session's row opens its conversation, rendered as the live log is, in the plan's sidebar; Back to session 3 resumes today's", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    plansApi.startPlanSession.mockResolvedValue({ session_id: "s2" });
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("plan-sidebar")).toBeTruthy());
    api.resumeSession.mockResolvedValueOnce({ session: { id: "s-1", topic: "Big-O" }, messages: [{ id: "o1", role: "assistant", content: "Count the **steps**.", created_at: "" }] });
    fireEvent.click(screen.getByTestId("plan-sidebar-open-1"));
    const transcript = await screen.findByTestId("loop-readonly-transcript");
    expect(api.resumeSession).toHaveBeenCalledWith("s-1");
    expect(within(transcript).getByTestId("tutor-turn")).toBeTruthy(); // the live log's turn, not a raw text bubble
    expect(screen.getByTestId("plan-sidebar-session-1").dataset.view).toBe("transcript");
    expect(screen.getByTestId("tutor-session-title").textContent).toBe("Session 1 of 4");
    const back = screen.getByTestId("loop-readonly-new-session");
    expect(back.textContent).toBe("Back to session 3");
    fireEvent.click(back);
    await waitFor(() => expect(plansApi.startPlanSession).toHaveBeenCalledWith("u1", "plan-1", 3));
  });

  it("a finished session keeps its artifacts (phase 2): its card under the reply it was made for, Artifacts n, the pane", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    made.listArtifacts.mockResolvedValue({ artifacts: [{
      id: "a9", course_id: "c1", session_id: "s-1", kind: "sheet", title: "Big-O sheet", topic: "Big-O",
      content: { takeaways: ["Drop the constants."], columns: [], rows: [], traps: [] }, created_at: "2026-12-05T10:00:00Z",
    }] });
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("plan-sidebar")).toBeTruthy());
    api.resumeSession.mockResolvedValueOnce({ session: { id: "s-1", topic: "Big-O" }, messages: [
      { id: "o0", role: "user", content: "Make me a cheat sheet on Big-O", created_at: "2026-12-05T09:59:59Z" },
      { id: "o1", role: "assistant", content: "I made you a cheat sheet.", created_at: "2026-12-05T10:00:05Z" },
    ] });
    fireEvent.click(screen.getByTestId("plan-sidebar-open-1"));
    const transcript = await screen.findByTestId("loop-readonly-transcript");
    const card = await within(transcript).findByTestId("artifact-card-made:a9");
    expect(screen.getByTestId("tutor-panel-toggle")).toBeTruthy();
    fireEvent.click(card);
    expect(within(await screen.findByTestId("artifact-pane")).getByTestId("artifact-sheet")).toBeTruthy();
  });

  it("clicking between sessions (owner, 2026-12-06): while one loads the plan sidebar stays, its row raised, and no empty chat shows; a start answered after Back to the course stays there", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("plan-sidebar")).toBeTruthy());
    const transcript = deferred<{ session: { id: string; topic: string }; messages: never[] }>();
    api.resumeSession.mockReturnValueOnce(transcript.promise);
    fireEvent.click(screen.getByTestId("plan-sidebar-open-1"));
    // it used to fall back to the Tutor sidebar beside an empty chat for as long as the load took
    expect(screen.getByTestId("plan-sidebar")).toBeTruthy();
    expect(screen.queryByTestId("tutor-sidebar")).toBeNull();
    expect(screen.getByTestId("plan-sidebar-session-1").dataset.view).toBe("transcript");
    await waitFor(() => expect(screen.queryByTestId("tutor-input")).toBeNull());
    await act(async () => transcript.resolve({ session: { id: "s-1", topic: "Big-O" }, messages: [] }));
    await screen.findByTestId("loop-readonly-transcript");
    expect(screen.getByTestId("plan-sidebar-session-1").dataset.view).toBe("transcript");
    // today's row starts (resumes) it; the student goes back to the course before it answers
    const start = deferred<{ session_id: string }>();
    plansApi.startPlanSession.mockReturnValueOnce(start.promise);
    fireEvent.click(screen.getByTestId("plan-sidebar-open-3"));
    expect(screen.getByTestId("plan-sidebar-session-3").dataset.view).toBe("live");
    fireEvent.click(screen.getByTestId("tutor-crumb-course"));
    await waitFor(() => expect(screen.getByTestId("loop-phase").dataset.view).toBe("course"));
    const resumes = api.resumeSession.mock.calls.length;
    await act(async () => start.resolve({ session_id: "s2" }));
    expect(screen.getByTestId("loop-phase").dataset.view).toBe("course");
    expect(api.resumeSession.mock.calls.length).toBe(resumes);
  });

  it("the plan sidebar's back goes to the Tutor's home (owner, 2026-12-06), the bar's course crumb to the course", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    await resumedTeach();
    const back = await screen.findByTestId("plan-sidebar-back");
    expect(back.getAttribute("aria-label")).toBe("Back to Tutor");
    fireEvent.click(back);
    await waitFor(() => expect(screen.getByTestId("loop-phase").dataset.view).toBe("home"));
  });

  it("a later session's row shows what it covers and starts it early", async () => {
    plansApi.listPlans.mockResolvedValue([running()]);
    plansApi.startPlanSession.mockResolvedValue({ session_id: "s9" });
    api.getLoopSessionStatus.mockResolvedValue(status({ kind: "plan", plan_id: "plan-1" }));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("plan-sidebar")).toBeTruthy());
    fireEvent.click(screen.getByTestId("plan-sidebar-open-4"));
    expect(screen.getByTestId("plan-sidebar-session-4").dataset.view).toBe("preview");
    fireEvent.click(screen.getByTestId("plan-sidebar-start-4"));
    await waitFor(() => expect(plansApi.startPlanSession).toHaveBeenCalledWith("u1", "plan-1", 4));
  });

  it("a plan-less session keeps the Tutor sidebar, no pill and its actions under the turn", async () => {
    await resumedTeach();
    expect(screen.getByTestId("tutor-topbar").dataset.kind).toBe("session");
    expect(screen.queryByTestId("tutor-session-kind")).toBeNull();
    expect(screen.getByTestId("tutor-sidebar")).toBeTruthy();
    expect(screen.queryByTestId("plan-sidebar")).toBeNull();
    expect(screen.getByTestId("tutor-messages")).toContainElement(screen.getByTestId("loop-turn-actions"));
    expect(screen.getByTestId("loop-check-me")).toBeTruthy();
  });
});

describe("U9 — How was that session? is asked on the wrap-up, with its ends labelled", () => {
  it("asks once per session (paced), never after the student has left", async () => {
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    const rating = await screen.findByTestId("loop-close-rating");
    expect(within(rating).getByText("How was that session?")).toBeTruthy();
    expect(within(rating).getByRole("button", { name: /Frustrating/ })).toBeTruthy();
    expect(within(rating).getByRole("button", { name: /Great/ })).toBeTruthy();
    expect(sessionStorage.getItem("sapling_last_session_context")).toBeNull();
  });

  it("a session already asked about is not asked again", async () => {
    localStorage.setItem("sapling_feedback_sessions", JSON.stringify(["s2"]));
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    await screen.findByTestId("loop-close-summary");
    expect(screen.queryByTestId("loop-close-rating")).toBeNull();
  });
});

describe("NC — Check me on concepts with no check question", () => {
  it("names them instead of claiming the plan is done", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: { concepts: [
      { node_id: "n1", concept_name: "Recursion", kind: "new" }, { node_id: "n2", concept_name: "Stacks", kind: "new" },
    ], cursor: 0 } }));
    api.nextLoopCheck.mockResolvedValue({ phase: "teach", check: null, plan_done: true, checks_unavailable_node_ids: ["n1", "n2"] });
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    const note = await screen.findByText(/No check questions are ready yet/);
    expect(note.textContent).toBe(
      "No check questions are ready yet for Recursion and Stacks. You can keep learning with the tutor, or wrap up the session when you're ready.",
    );
    expect(screen.queryByText(/every concept in today's plan/)).toBeNull();
  });

  it("an empty list keeps the plan-done note, and preparing keeps its own", async () => {
    api.nextLoopCheck.mockResolvedValueOnce({ phase: "teach", check: null, plan_done: true, checks_unavailable_node_ids: [] })
      .mockResolvedValueOnce({ phase: "teach", check: null, plan_done: true, preparing: true, checks_unavailable_node_ids: ["n1"] });
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect(await screen.findByText(/every concept in today's plan/)).toBeTruthy();
    await waitFor(() => expect((screen.getByTestId("loop-check-me") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("loop-check-me"));
    expect(await screen.findByText("Preparing practice questions from your upload…", { selector: "[role=status]" })).toBeTruthy();
  });
});

describe("A1/A2 — an answer whose check the server closed selects another check", () => {
  const closedDetails = [
    ["moved past", "This check was closed while your answer was graded. Select another check to continue.", /nothing was recorded/],
    ["refused for good", "This answer could not be recorded. Select another check to continue.", /couldn't be recorded/],
  ] as const;
  it.each(closedDetails)("a 409 (%s) frees the box, says why and asks /check/next — no error toast", async (_why, detail, copy) => {
    const next = { ...pose, question_hash: "qh8", prompt: "What does the stack hold?" };
    api.nextLoopCheck.mockResolvedValueOnce({ phase: "check", check: pose }).mockResolvedValueOnce({ phase: "check", check: next });
    api.streamLoopCheckAnswer.mockRejectedValue(new ApiError(JSON.stringify({ detail }), 409));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await waitFor(() => expect(api.nextLoopCheck).toHaveBeenCalledTimes(2));
    expect((await screen.findByTestId("loop-check-prompt")).textContent).toContain("What does the stack hold?");
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(copy));
    expect(toast.error).not.toHaveBeenCalled();
    expect(api.getLoopSessionStatus).toHaveBeenCalledTimes(1); // the resume read only: no reconcile
  });

  it("any other 409 on a submission still goes the old way", async () => {
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    api.streamLoopCheckAnswer.mockRejectedValue(new ApiError(JSON.stringify({ detail: "already graded" }), 409));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await waitFor(() => expect(api.getLoopSessionStatus).toHaveBeenCalledTimes(2)); // reconcile
    expect(api.nextLoopCheck).toHaveBeenCalledTimes(1);
    expect(toast.info).not.toHaveBeenCalled();
  });
});

describe("B4 — a replayed turn changes no state", () => {
  it("shows the replayed reply and leaves the note, phase and check as they were", async () => {
    api.nextLoopCheck.mockResolvedValue({ phase: "teach", check: null, plan_done: true, checks_unavailable_node_ids: [] });
    api.streamLoopChat.mockResolvedValueOnce({ reply: "The reply you already got.", graph_update: {}, mastery_changes: [], replayed: true })
      .mockResolvedValueOnce(turn({ reply: "A fresh turn.", phase: "teach" }));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect(await screen.findByText(/every concept in today's plan/)).toBeTruthy();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "and then?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await screen.findByText("The reply you already got.");
    expect(screen.getByText(/every concept in today's plan/)).toBeTruthy(); // a replay is not a served turn
    expect(screen.getByTestId("loop-phase").getAttribute("data-phase")).toBe("teach");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "one more" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await screen.findByText("A fresh turn.");
    await waitFor(() => expect(screen.queryByText(/every concept in today's plan/)).toBeNull()); // a served turn clears it
  });
});

describe("Z58 — Try again after a failed start repeats that start", () => {
  const node = { id: "n1", concept_name: "Recursion", mastery_tier: "struggling", mastery_score: 0.2, is_subject_root: false, subject: "Intro CS", course_id: "c1" };
  beforeEach(() => {
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.getGraph.mockResolvedValue({ nodes: [node], edges: [], stats: {} });
    api.startLoopSession.mockRejectedValueOnce(new ApiError("boom", 503)).mockResolvedValue({ session_id: "s9", initial_message: "" });
    api.nextLoopProbe.mockResolvedValue(probeItem);
  });

  it("a ?topic= start retries on its topic", async () => {
    search.params = new URLSearchParams("topic=Recursion");
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("loop-start-retry"));
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession.mock.calls.map((c) => c[2])).toEqual(["Recursion", "Recursion"]);
  });

  it("a chat retries with its first message", async () => {
    chat.streamChatStart.mockRejectedValueOnce(new ApiError("boom", 503)).mockImplementation(chatOpens("s9", turn({ reply: "Sure." })));
    render(<LoopLearn />);
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "What is a heap?" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    fireEvent.click(await screen.findByTestId("loop-start-retry"));
    expect(await screen.findByText("Sure.")).toBeTruthy();
    expect(chat.streamChatStart.mock.calls.map((c) => c[0].message)).toEqual(["What is a heap?", "What is a heap?"]);
  });

});

describe("Z64 — one open session per course, from the read-only view too", () => {
  it("'Start a new session' on a read-only transcript wraps up the course's open session first", async () => {
    const today = new Date().toISOString();
    api.getSessions.mockResolvedValue({ sessions: [
      { id: "old", topic: "Big-O practice", mode: "socratic", course_id: "c1", started_at: today, ended_at: null, message_count: 3, is_active: true, loop_open: false },
    ] });
    api.resumeSession.mockImplementation(async (id: string) => ({ session: { id, topic: "x" }, messages: [{ id: `m-${id}`, role: "assistant", content: id === "s2" ? "welcome back" : `chat ${id}`, created_at: "" }] }));
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: "" });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("tutor-side-chat-old"));
    await screen.findByTestId("loop-readonly-transcript");
    fireEvent.click(screen.getByTestId("loop-readonly-new-session"));
    await waitFor(() => expect(api.startLoopSession).toHaveBeenCalledTimes(1));
    expect(api.closeLoopSession).toHaveBeenCalledWith("s2", "u1");
    expect(api.closeLoopSession.mock.invocationCallOrder[0]).toBeLessThan(api.startLoopSession.mock.invocationCallOrder[0]);
  });

});

describe("Z63 — a failed map read says so, with a retry, never an empty map", () => {
  it("the course page shows the failure; Try again reads the map again", async () => {
    api.getGraph.mockRejectedValueOnce(new ApiError("boom", 503))
      .mockResolvedValue({ nodes: [{ id: "n1", concept_name: "Recursion", mastery_tier: "learning", mastery_score: 0.4, is_subject_root: false, subject: "Intro CS", course_id: "c1" }], edges: [], stats: {} });
    await resumedTeach();
    // the session panel (the artifacts pane) lists no map rather than an empty one
    await waitFor(() => expect(api.getGraph).toHaveBeenCalledTimes(1));
    openArtifacts();
    expect(within(screen.getByTestId("artifact-pane")).queryByTestId("artifact-row-map")).toBeNull();
    expect(screen.queryByText("Concepts appear here as you learn.")).toBeNull();
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    const page = await screen.findByTestId("chat-course");
    const failed = await within(page).findByTestId("chat-course-concepts-error");
    expect(page.textContent).not.toContain("Concepts appear here as you learn.");
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(page).queryByTestId("chat-course-concepts-error")).toBeNull());
    expect(api.getGraph).toHaveBeenCalledTimes(2);
    expect(within(page).getByTestId("chat-course-ready-n1")).toBeTruthy();
  });
});

describe("K08 — the current concept follows the plan cursor the server moved", () => {
  const plan2 = (cursor: number) => ({ concepts: [
    { node_id: "n1", concept_name: "Recursion", kind: "new" },
    { node_id: "n2", concept_name: "Stacks", kind: "new" },
  ], cursor });

  it("after a graded check moves the cursor, the next check, the phase line and the panel name the next concept", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan2(0) }));
    const next = { ...pose, question_hash: "qh8", prompt: "What does the stack hold?" };
    api.nextLoopCheck.mockResolvedValueOnce({ phase: "check", check: pose }).mockResolvedValueOnce({ phase: "check", check: next });
    api.streamLoopCheckAnswer.mockResolvedValue(turn({
      reply: "Not quite.", phase: "feedback", graded: true, verdict: "not_yet",
      learner_state: [{ node_id: "n1", p_known: 0.4, band: "develop" }], approved_plan: plan2(1),
    }));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect((await screen.findByTestId("loop-check-card")).textContent).toContain("Recursion");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const banner = await screen.findByTestId("loop-verdict");
    expect(banner.textContent).not.toContain("· check"); // the verdict has no eyebrow (subtract pass)
    expect(screen.getByTestId("loop-continue").textContent).toBe("Continue"); // the next step is Continue's
    openArtifacts();
    fireEvent.click(await screen.findByTestId("artifact-row-plan"));
    const current = (await screen.findByTestId("artifact-plan")).querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain("Stacks");
    await waitFor(() => expect((screen.getByTestId("loop-check-me") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("loop-check-me"));
    const livePrompt = () => liveCheck()!.querySelector<HTMLElement>('[data-testid="loop-check-prompt"]')!;
    await waitFor(() => expect(livePrompt().getAttribute("data-question-hash")).toBe("qh8"));
    expect(liveCheck()!.textContent).toContain("Stacks"); // its label
    expect(liveCheck()!.textContent).not.toContain("Recursion");
  });

  it("Check me that moved past a concept with no check names the concept it posed on", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan2(0) }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose, approved_plan: plan2(1) });
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect((await screen.findByTestId("loop-check-card")).textContent).toContain("Stacks");
  });

  it("a not-yet that stays on the concept names no next concept", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan2(0) }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    api.streamLoopCheckAnswer.mockResolvedValue(turn({
      reply: "Not quite.", phase: "feedback", graded: true, verdict: "not_yet",
      learner_state: [{ node_id: "n1", p_known: 0.4, band: "develop" }],
    }));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await screen.findByTestId("loop-verdict");
    expect(screen.getByTestId("loop-continue").textContent).toBe("Continue");
  });
});

describe("K26 — a request the session's phase refuses re-reads where the session is", () => {
  const phaseMoved = (detail: string) => new ApiError(JSON.stringify({ detail }), 409, { body: { detail } });

  it("the plan of a session wrapped up in another tab shows its wrap-up, never 'phase is close'", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "plan")]));
    api.getLoopSessionStatus.mockResolvedValueOnce(status({ loop_phase: "plan", phase: "plan" }))
      .mockResolvedValue(status({ loop_phase: "close", phase: "teach" }));
    api.getLoopPlan.mockRejectedValue(phaseMoved("phase is close"));
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "plan" });
    render(<LoopLearn />);
    await waitFor(() => expect(screen.getByTestId("loop-phase").getAttribute("data-phase")).toBe("close"));
    expect(api.closeLoopSession).toHaveBeenCalledWith("s2", "u1");
    expect(toast.error).not.toHaveBeenCalled();
    expect(api.getLoopPlan).toHaveBeenCalledTimes(1);
  });

  it("a check-in another tab finished goes to its plan instead of a retry that always fails", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "probe")]));
    api.getLoopSessionStatus.mockResolvedValueOnce(status({ loop_phase: "probe", phase: "probe" }))
      .mockResolvedValue(status({ loop_phase: "plan", phase: "plan" }));
    api.nextLoopProbe.mockRejectedValue(phaseMoved("phase is plan"));
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 }], order: [] });
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-plan-approve")).toBeTruthy();
    expect(screen.queryByTestId("loop-probe-retry")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
    expect(api.nextLoopProbe).toHaveBeenCalledTimes(1);
  });

  it("Check me on a session another device moved back to planning shows that plan", async () => {
    api.getLoopSessionStatus.mockResolvedValueOnce(status())
      .mockResolvedValue(status({ loop_phase: "plan", phase: "plan" }));
    api.nextLoopCheck.mockRejectedValue(phaseMoved("finish the plan first"));
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n3", concept_name: "Queues", kind: "new", p_known: 0.3 }], order: [] });
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect(await screen.findByTestId("loop-plan-approve")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("a start that wraps up a session the server no longer has goes ahead", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "teach")]));
    api.closeLoopSession.mockRejectedValue(new ApiError(JSON.stringify({ detail: "Session not found" }), 404, { body: { detail: "Session not found" } }));
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    search.params = new URLSearchParams("topic=Intro%20CS&resume=s2"); // offered over the open session
    render(<LoopLearn />);
    await screen.findByText("welcome back");
    fireEvent.click(await screen.findByTestId("loop-topic-start"));
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("K29 — an open session past the open list's cap is in progress and resumes in its own course", () => {
  it("lists it as in progress and resumes it, never read-only", async () => {
    const today = new Date().toISOString();
    const old = new Date(Date.now() - 9 * 86_400_000).toISOString();
    api.getSessions.mockResolvedValue({ sessions: [
      { id: "s2", topic: "t s2", mode: "socratic", course_id: "c1", started_at: today, ended_at: null, message_count: 3, is_active: true, loop_open: true },
      { id: "old", topic: "Quiz ask", mode: "socratic", course_id: "c1", started_at: old, ended_at: null, message_count: 2, is_active: true, loop_open: true },
    ] });
    const resumeOld = { session_id: "old", topic: "Quiz ask", started_at: old, phase: "teach", course_id: "c1" };
    api.listLoopSessionsFor.mockImplementation(async (_u: string, _c: string, wanted: string | null) => ({
      sessions: [{ ...open("s2", "teach"), started_at: today }], complete: false,
      resume: wanted === "old" ? resumeOld : wanted === "s2" ? { ...open("s2", "teach"), started_at: today } : null,
    }));
    search.params = new URLSearchParams("resume=s2"); // opened from its link
    api.resumeSession.mockImplementation(async (id: string) => ({ session: { id }, messages: [{ id: `m-${id}`, role: "assistant", content: id === "old" ? "about the quiz" : "welcome back", created_at: "" }] }));
    render(<LoopLearn />);
    await screen.findByText("welcome back");
    fireEvent.click(await screen.findByTestId("tutor-side-chat-old"));
    await screen.findByText("about the quiz");
    expect(api.listLoopSessionsFor).toHaveBeenLastCalledWith("u1", "c1", "old");
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("old");
    expect(screen.queryByTestId("loop-readonly-transcript")).toBeNull();
    expect(screen.getByTestId("loop-close-button")).toBeTruthy(); // it can be wrapped up from its own course
  });
});

describe("Tutor hierarchy — where each start goes", () => {
  const node = { id: "n1", concept_name: "Recursion", mastery_tier: "struggling", mastery_score: 0.2, is_subject_root: false, subject: "Intro CS", course_id: "c1" };
  const newPlanOpened = async () => {
    await waitFor(() => expect(screen.getByTestId("loop-phase").dataset.view).toBe("newPlan"));
    expect(api.startLoopSession).not.toHaveBeenCalled();
  };
  beforeEach(() => {
    api.getGraph.mockResolvedValue({ nodes: [node], edges: [], stats: {} });
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
  });

  it("'Learn X' on the Tutor home opens New plan with X as the student's own pick", async () => {
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("chat-suggest-concept"));
    await newPlanOpened();
    expect(screen.queryByTestId("chat-suggest-ask")).toBeNull(); // no "Just ask a question" pill
  });

  it("a map, Dashboard or quiz Learn link (?concept=) opens New plan on its concept", async () => {
    search.params = new URLSearchParams("topic=Recursion&concept=n1&course=c1&mode=socratic");
    render(<LoopLearn />);
    await newPlanOpened();
  });

  it("the calendar's Prepare link (?milestone=) opens New plan on that exam", async () => {
    search.params = new URLSearchParams("course=c1&milestone=m1");
    render(<LoopLearn />);
    await newPlanOpened();
  });

  it("the Study hub's Ask Clov link (?view=new-plan) opens New plan for the course", async () => {
    search.params = new URLSearchParams("course=c1&view=new-plan");
    render(<LoopLearn />);
    await newPlanOpened();
  });

  it("Send to tutor's link starts a chat on the note: its title is the first message, the note named", async () => {
    search.params = new URLSearchParams("topic=Week%203&course=c1&note=note1&concept=n1%2Cn2");
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn({ reply: "Your week 3 notes cover…" })));
    render(<LoopLearn />);
    expect(await screen.findByText("Your week 3 notes cover…")).toBeTruthy();
    expect(chatStartOf(chat.streamChatStart)).toEqual({ userId: "u1", courseId: "c1", topic: "Week 3", message: "Week 3", mode: "", fromNoteId: "note1" });
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
  });

  it("a bare ?topic= link still starts a plan-less session on its topic", async () => {
    search.params = new URLSearchParams("topic=Recursion");
    render(<LoopLearn />);
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Recursion", "", undefined, null);
    expect(screen.getByTestId("tutor-topbar").dataset.kind).toBe("session");
  });

  it("a course page's concept tile opens New plan on it; its Ask box starts a chat", async () => {
    chat.streamChatStart.mockImplementation(chatOpens("s9", turn({ reply: "Recursion is…" })));
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("tutor-course-c1"));
    await screen.findByTestId("chat-course");
    fireEvent.click(await screen.findByTestId("chat-course-ready-n1"));
    await newPlanOpened();
    fireEvent.click(screen.getByTestId("tutor-course-c1"));
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "Explain recursion" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(await screen.findByText("Recursion is…")).toBeTruthy();
    expect(chatStartOf(chat.streamChatStart)?.message).toBe("Explain recursion");
  });
});

describe("Tutor redesign phase 4 — the rebuilt verdict", () => {
  const plan2 = { concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new" }, { node_id: "n2", concept_name: "Stacks", kind: "new" }], cursor: 0 };
  async function answer(result: object) {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan2 }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    api.streamLoopCheckAnswer.mockResolvedValue(turn({ reply: "Feedback.", phase: "feedback", graded: true, ...result }));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    return screen.findByTestId("loop-verdict");
  }

  it("a correct answer after a hint: half credit, one line, the skill change once", async () => {
    const card = await answer({
      verdict: "correct", credit: "partial", credit_reasons: ["hint"],
      learner_state: [{ node_id: "n1", p_known: 0.42, band: "develop" }],
    });
    expect(card.querySelector(".chip")).toBeNull(); // quiet words, no chip
    expect(within(card).getByTestId("loop-verdict-title").textContent).toBe("Partly right");
    // under the feedback, inside its turn
    expect(screen.getAllByTestId("tutor-turn").find((t) => t.textContent?.trim().startsWith("Feedback."))).toContainElement(card);
    expect(screen.getByTestId("loop-verdict-credit").textContent).toBe(
      "You used a hint, so this counts half toward Recursion. Try the next one on your own.",
    );
    expect(screen.getByTestId("loop-verdict-skill").textContent).toBe("Developing"); // its first measurement
    expect(screen.getByTestId("loop-continue").textContent).toBe("Continue");
  });

  it("a confident miss: Not quite, why the next step waits, and Continue counts the hold down", async () => {
    const card = await answer({
      verdict: "not_yet", feedback_dwell_ms: 6000,
      learner_state: [{ node_id: "n1", p_known: 0.2, band: "novice" }],
    });
    expect(within(card).getByTestId("loop-verdict-title").textContent).toBe("Not quite");
    expect(screen.getByTestId("loop-verdict-sure").textContent).toBe("You were sure about this one, so take a moment with it.");
    expect(screen.queryByTestId("loop-feedback-dwell")).toBeNull(); // the card says it, once
  });

});

describe("K07 — the verdict says what a correct answer earned", () => {
  const plan1 = { concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new" }], cursor: 0 };
  async function answerCorrect(credit?: "full" | "partial" | "none", reasons?: string[]) {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan1 }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose });
    api.streamLoopCheckAnswer.mockResolvedValue(turn({
      reply: "Right.", phase: "feedback", graded: true, verdict: "correct",
      learner_state: [{ node_id: "n1", p_known: 0.6, band: "develop" }], ...(credit ? { credit } : {}),
      ...(reasons ? { credit_reasons: reasons } : {}),
    }));
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    await screen.findByTestId("loop-check-prompt");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    return screen.findByTestId("loop-verdict");
  }

  it("a correct answer after a worked example or a shown answer does not say it counts", async () => {
    const banner = await answerCorrect("none");
    expect(banner.getAttribute("data-credit")).toBe("none");
    expect(within(banner).getByTestId("loop-verdict-title").textContent).toBe("Right");
    expect(banner.textContent).not.toContain("That answer counts toward this concept.");
    expect(banner.textContent).toContain("No skill change this time: the worked steps came before your answer.");
    expect(banner.textContent).not.toMatch(/because help was shown/);
  });

  it("a correct answer after a hint says it counts half", async () => {
    await answerCorrect("partial", ["hint"]);
    expect(screen.getByTestId("loop-verdict-credit").textContent).toContain("You used a hint, so this counts half toward Recursion.");
  });

  it("a partial credit names what reduced it, never a hint it did not use (review)", async () => {
    const banner = await answerCorrect("partial", ["recheck", "multi_concept"]);
    expect(banner.getAttribute("data-credit")).toBe("partial");
    expect(within(banner).getByTestId("loop-verdict-title").textContent).toBe("Partly right");
    expect(screen.getByTestId("loop-verdict-credit").textContent).toBe(
      "This counts partly toward Recursion, because this idea was already checked earlier this session and it tests more than one concept at once.",
    );
    expect(banner.textContent).not.toContain("hint");
  });

  it("a partial credit with no reason says only that it counts partly", async () => {
    const banner = await answerCorrect("partial");
    expect(screen.getByTestId("loop-verdict-credit").textContent).toBe("This counts partly toward Recursion.");
    expect(banner.textContent).not.toContain("because");
  });

  it("an unassisted correct answer, or a server that sends no credit, counts in full: the title says it", async () => {
    expect(within(await answerCorrect("full")).getByTestId("loop-verdict-title").textContent).toBe("Right");
    expect(screen.queryByTestId("loop-verdict-credit")).toBeNull();
    cleanup();
    expect(within(await answerCorrect()).getByTestId("loop-verdict-title").textContent).toBe("Right");
    expect(screen.queryByTestId("loop-verdict-credit")).toBeNull();
  });
});

describe("K11 — a refusal mid-stream is read as the refusal it is", () => {
  it("the daily AI limit is the pause banner with its reset time, not 'try again', and no Retry", async () => {
    const reset = "2026-11-21T00:00:00+00:00";
    api.streamLoopChat.mockRejectedValueOnce(Object.assign(
      new ChatStreamError("You've reached today's limit for AI features.", "r1", false),
      { code: "LLM_BUDGET_EXCEEDED", resetAt: reset },
    ));
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "why?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const banner = await screen.findByTestId("loop-budget-paused");
    expect(banner.getAttribute("data-reset-at")).toBe(reset);
    expect(banner.textContent).toContain("today's limit for AI features");
    expect(banner.textContent).not.toContain("Practice and review keep working");
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tutor-retry")).toBeNull();
    await waitFor(() => expect((screen.getByTestId("tutor-input") as HTMLTextAreaElement).value).toBe("why?"));
  });

  it("a session closed in another tab mid-stream shows the close, not 'couldn't answer'", async () => {
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: null });
    api.streamLoopChat.mockRejectedValueOnce(Object.assign(
      new ChatStreamError("this session is closed", "r1", false),
      { status: 409, body: { detail: "this session is closed" } },
    ));
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "why?" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await screen.findByTestId("loop-close-summary");
    expect(api.closeLoopSession).toHaveBeenCalledWith("s2", "u1");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("K10 — Stop while a saved reply types out keeps the saved turn", () => {
  it("the activated check and the reply stay after Stop; nothing is marked interrupted", async () => {
    const gate = deferred<void>();
    api.streamLoopChat.mockImplementation(async (_s: string, _u: string, _m: string, h: { onToken?: (d: string) => void; signal?: AbortSignal }) => {
      h.onToken?.("Here is the idea");
      await gate.promise; // done has arrived; the pacer is still revealing it
      expect(h.signal?.aborted).toBe(true); // Stop was pressed meanwhile
      return turn({ reply: "Here is the idea. Now try this one.", phase: "teach", check: pose });
    });
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "explain it" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    fireEvent.click(await screen.findByTestId("tutor-stop"));
    await act(async () => gate.resolve());
    expect((await screen.findByTestId("loop-check-prompt")).getAttribute("data-question-hash")).toBe("qh7");
    expect(screen.getByText("Here is the idea. Now try this one.")).toBeTruthy();
    expect(screen.queryByTestId("tutor-interrupted")).toBeNull();
    expect(screen.queryByTestId("tutor-retry")).toBeNull();
  });
});

describe("K52 — the prior is never shown as a measured skill", () => {
  it("a chat turn on a concept with no stored state leaves its plan tile unmeasured", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: { concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new" }], cursor: 0 } }));
    api.streamLoopChat.mockResolvedValue(turn({ reply: "Think about when it stops.", phase: "check",
      learner_state: [{ node_id: "n1", p_known: 0.35, band: "develop", measured: false }] }));
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "hmm" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    await screen.findByText("Think about when it stops.");
    openArtifacts();
    fireEvent.click(await screen.findByTestId("artifact-row-plan"));
    const tile = await screen.findByTestId("artifact-plan-n1");
    expect(tile.textContent).toContain("Unexplored"); // no measurement: no level and no percent
    expect(tile.textContent).not.toMatch(/\d+%/);
  });
});

describe("K34 — the check's answer box stops at the grader's 4,000-character cap", () => {
  it("the answer box carries the cap the server enforces", async () => {
    await withCheckItem();
    expect(screen.getByTestId("tutor-input")).toHaveAttribute("maxLength", "4000");
  });
});

describe("SUB — no model jargon on the Tutor's student surfaces (redesign subtract pass)", () => {
  // The audit's banned-terms list (lib/learningCopy.ts): words that name the
  // machinery, not the student's learning. Mastery may appear only on the
  // badge, which these surfaces do not render.
  const BANNED = BANNED_STUDENT_TERMS;
  const diagnosis = {
    status: "limited", stop_reason: "coverage_limit", skills: [{
      node_id: "n1", status: "partial", floor_difficulty: 1, ceiling_difficulty: null, independent_correct: 1, independent_incorrect: 1,
      independent_observations: 2, observations: 2, tested_difficulties: [1], available_difficulties: [1, 2, 3], contradictory_difficulties: [],
    }],
  };
  // Text node by text node, so adjacent elements' words never run together
  // ("Save" + "Cancel" would hide a banned word from \b).
  function visibleText(): string {
    const copy = document.body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[hidden], script, style").forEach((el) => el.remove());
    const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent ?? "");
    return parts.join(" ");
  }
  const expectClean = () => expect(visibleText()).not.toMatch(BANNED);

  it("the check-in card", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "probe")]));
    api.getLoopSessionStatus.mockResolvedValue(status({ loop_phase: "probe", phase: "probe" }));
    api.nextLoopProbe.mockResolvedValue({ ...probeItem, format: "mc_reason", options: [{ letter: "A", text: "x" }, { letter: "B", text: "y" }] });
    render(<LoopLearn />);
    await screen.findByTestId("loop-probe-option-A");
    expectClean();
  });

  it("the goal editor", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "plan")]));
    api.getLoopSessionStatus.mockResolvedValue(status({ loop_phase: "plan", phase: "plan" }));
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 }], order: [] });
    api.getGraph.mockResolvedValue({ nodes: [{ id: "n1", name: "Recursion" }], edges: [], stats: {} });
    render(<LoopLearn />);
    const button = await screen.findByTestId("loop-set-goal");
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await screen.findByRole("form", { name: "Learning goal" });
    expectClean();
  });

  it("the plan", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([open("s2", "plan")]));
    api.getLoopSessionStatus.mockResolvedValue(status({ loop_phase: "plan", phase: "plan", diagnosis }));
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 }], order: [],
      starting: [{ node_id: "n1", p_known: 0.3 }] });
    render(<LoopLearn />);
    await screen.findByTestId("loop-plan-approve");
    expectClean();
  });

  it("the lesson and its check card", async () => {
    await withCheckItem();
    expectClean();
  });

  it("the wrap-up", async () => {
    api.closeLoopSession.mockResolvedValue({
      close: { ...closeRecord, concepts: [{ node_id: "n1", p_before: 0.3, p_after: 0.6 }] }, model_written: false, close_phase: "teach",
    });
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    await screen.findByTestId("loop-close-summary");
    expectClean();
  });
});

describe("K31 — the Tutor sidebar renames and deletes sessions (owner, 2026-12-01: kept)", () => {
  const today = new Date().toISOString();
  const recent = (id: string, topic: string, loopOpen: boolean) => (
    { id, topic, mode: "socratic", course_id: "c1", started_at: today, ended_at: null, message_count: 2, is_active: true, loop_open: loopOpen }
  );

  /** Opens a chat row's … menu and picks Rename or Delete (the menu is portaled). */
  async function pickFromMenu(side: HTMLElement, id: string, item: "rename" | "delete") {
    fireEvent.pointerDown(within(side).getByTestId(`tutor-session-menu-${id}`), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId(`tutor-session-${item}-${id}`));
  }

  async function sidebar() {
    api.getSessions.mockResolvedValue({ sessions: [recent("s2", "t s2", true), recent("old", "Big-O practice", false)] });
    await resumedTeach();
    const side = screen.getByTestId("tutor-sidebar");
    await within(side).findByTestId("tutor-session-row-old");
    return side;
  }

  it("renames a session in place", async () => {
    api.renameSession.mockResolvedValue({ updated: true, session: { id: "old", topic: "Big-O review" } });
    const side = await sidebar();
    await pickFromMenu(side, "old", "rename");
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Big-O review" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(api.renameSession).toHaveBeenCalledWith("old", "u1", "Big-O review"));
    expect(await within(side).findByText("Big-O review")).toBeTruthy();
    expect(within(side).queryByText("Big-O practice")).toBeNull();
  });

  it("Escape leaves the name as it was", async () => {
    const side = await sidebar();
    await pickFromMenu(side, "old", "rename");
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Nope" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(within(side).getByText("Big-O practice")).toBeTruthy();
    expect(api.renameSession).not.toHaveBeenCalled();
  });

  it("puts the name back and says so when the rename fails", async () => {
    api.renameSession.mockRejectedValue(new Error("nope"));
    const side = await sidebar();
    await pickFromMenu(side, "old", "rename");
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Big-O review" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(await within(side).findByText("Big-O practice")).toBeTruthy();
  });

  it("deletes after a confirm; deleting the open one leaves nothing of it on screen and goes home", async () => {
    api.deleteSession.mockResolvedValue({ deleted: true });
    const side = await sidebar();
    await pickFromMenu(side, "s2", "delete");
    expect(api.deleteSession).not.toHaveBeenCalled(); // the first pick only arms it
    fireEvent.click(screen.getByTestId("tutor-session-delete-s2"));
    await waitFor(() => expect(api.deleteSession).toHaveBeenCalledWith("s2", "u1"));
    await waitFor(() => expect(within(side).queryByTestId("tutor-session-row-s2")).toBeNull());
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("");
    expect(screen.getByTestId("loop-phase").getAttribute("data-view")).toBe("home");
    expect(toast.success).toHaveBeenCalledWith("Session deleted.");
  });
});

describe("switching chats (owner, 2026-12-07: the bar said Tutor, then the title; the chat went blank; it was slow)", () => {
  const today = new Date().toISOString();
  const course2 = { course_id: "c2", course_name: "Data Structures", course_code: "CS 201" };
  const recent = (id: string, topic: string, courseId: string, loopOpen: boolean) => (
    { id, topic, mode: "socratic", course_id: courseId, started_at: today, ended_at: null, message_count: 2, is_active: true, loop_open: loopOpen, kind: "chat" }
  );
  const chatOpen = (id: string, topic: string) => ({ ...open(id, "teach", topic), kind: "chat" });
  const title = () => screen.getByTestId("tutor-session-title").textContent;
  const composer = () => screen.queryByTestId("tutor-input") as HTMLTextAreaElement | null;

  /** s2 resumed in CS 101; the sidebar lists s3 (CS 101), s5 (CS 201) and a wrapped-up chat. */
  async function onChat() {
    api.getCourses.mockResolvedValue({ courses: [course, course2] });
    api.getSessions.mockResolvedValue({ sessions: [
      recent("s2", "Recursion basics", "c1", true), recent("s3", "Graphs intro", "c1", true),
      recent("s5", "Trees", "c2", true), recent("old", "Big-O practice", "c1", false),
    ] });
    const first = listed([chatOpen("s2", "Recursion basics"), chatOpen("s3", "Graphs intro")]);
    api.listLoopSessionsFor.mockImplementation(async (_u: string, cid: string) => (cid === "c1" ? first : { sessions: [], resume: null }));
    render(<LoopLearn />);
    await screen.findByText("welcome back");
    await screen.findByTestId("tutor-side-chat-s3");
    await waitFor(() => expect(title()).toBe("Recursion basics"));
  }

  it("a chat in the same course: its title at once, its skeleton under it, its messages and status read together", async () => {
    await onChat();
    const reads = { sessions: api.getSessions.mock.calls.length, plans: plansApi.listPlans.mock.calls.length };
    const messages = deferred<object>();
    api.resumeSession.mockReturnValueOnce(messages.promise);
    fireEvent.click(screen.getByTestId("tutor-side-chat-s3"));
    expect(title()).toBe("Graphs intro");
    expect(screen.getByTestId("tutor-conversation-loading")).toBeTruthy();
    expect(screen.queryByText("welcome back")).toBeNull();
    // the composer stays, waiting
    expect(composer()?.disabled).toBe(true);
    // its status is asked for before its messages answer: one round trip, not two
    await waitFor(() => expect(api.getLoopSessionStatus).toHaveBeenCalledWith("s3", "u1"));
    expect(api.resumeSession).toHaveBeenLastCalledWith("s3");
    await act(async () => messages.resolve({ session: { id: "s3" }, messages: [{ id: "m9", role: "assistant", content: "graphs, then", created_at: "" }] }));
    expect(await screen.findByText("graphs, then")).toBeTruthy();
    expect(screen.queryByTestId("tutor-conversation-loading")).toBeNull();
    expect(title()).toBe("Graphs intro");
    await waitFor(() => expect(composer()?.disabled).toBe(false));
    // a switch to a listed chat lists nothing again
    expect(api.getSessions.mock.calls.length).toBe(reads.sessions);
    expect(plansApi.listPlans.mock.calls.length).toBe(reads.plans);
    expect(api.resumeSession.mock.calls.filter(([id]) => id === "s3")).toHaveLength(1);
  });

  it("a chat in another course: its title and course at once, never Tutor, and its messages read while that course's sessions list", async () => {
    await onChat();
    const list = deferred<object>();
    api.listLoopSessionsFor.mockImplementation((_u: string, cid: string) => (cid === "c2" ? list.promise : Promise.resolve({ sessions: [], resume: null })));
    api.resumeSession.mockResolvedValue({ session: { id: "s5" }, messages: [{ id: "m5", role: "assistant", content: "trees grow down", created_at: "" }] });
    fireEvent.click(screen.getByTestId("tutor-side-chat-s5"));
    expect(title()).toBe("Trees");
    expect(screen.getByTestId("tutor-session-kind").dataset.kind).toBe("chat");
    await waitFor(() => expect(screen.getByTestId("tutor-crumb-course").textContent).toBe("CS 201"));
    expect(title()).toBe("Trees");
    expect(screen.getByTestId("tutor-conversation-loading")).toBeTruthy();
    // read ahead, not after the list
    expect(api.resumeSession).toHaveBeenLastCalledWith("s5");
    await act(async () => list.resolve({ sessions: [chatOpen("s5", "Trees")], resume: { ...chatOpen("s5", "Trees"), course_id: "c2" }, complete: true }));
    expect(await screen.findByText("trees grow down")).toBeTruthy();
    expect(title()).toBe("Trees");
    expect(api.resumeSession.mock.calls.filter(([id]) => id === "s5")).toHaveLength(1);
  });

  it("a deep link to an open session no list or recents name (plan phase): its plan and Set goal, not a chat", async () => {
    // learn-loop.spec.ts' synthetic preflight session: plan-phase, plan-less, unlisted
    const id = "e2e-practice-preflight";
    search.params = new URLSearchParams(`course=c1&resume=${id}`);
    const entry = { session_id: id, topic: "Synthetic fixture", started_at: today, phase: "plan", kind: "session", plan_id: null };
    api.listLoopSessionsFor.mockResolvedValue({ sessions: [entry], resume: { ...entry, course_id: "c1" }, complete: true });
    api.getLoopSessionStatus.mockResolvedValue(status({ session_id: id, kind: "session", plan_id: null, loop_phase: "plan", phase: "teach" }));
    api.resumeSession.mockResolvedValue({ session: { id }, messages: [] });
    api.getLoopPlan.mockResolvedValue({ concepts: [{ node_id: "n1", concept_name: "Recursion", kind: "new", p_known: 0.3 }], order: [] });
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-set-goal")).toBeTruthy();
    expect(screen.getByTestId("loop-phase").dataset.phase).toBe("plan");
    expect(screen.getByTestId("loop-phase").dataset.sessionId).toBe(id);
    expect(screen.getByTestId("tutor-topbar").dataset.kind).toBe("session");
    expect(screen.queryByTestId("tutor-conversation-loading")).toBeNull();
    expect(api.getLoopPlan).toHaveBeenCalledWith(id, "u1");
  });

  it("a wrapped-up chat: its title at once and a transcript's skeleton (no composer), then its transcript", async () => {
    await onChat();
    const transcript = deferred<object>();
    api.resumeSession.mockReturnValueOnce(transcript.promise);
    fireEvent.click(screen.getByTestId("tutor-side-chat-old"));
    expect(title()).toBe("Big-O practice");
    expect(screen.getByTestId("tutor-conversation-loading")).toBeTruthy();
    await waitFor(() => expect(composer()).toBeNull());
    await act(async () => transcript.resolve({ session: { id: "old", topic: "Big-O practice" }, messages: [{ id: "m3", role: "assistant", content: "n log n", created_at: "" }] }));
    const log = await screen.findByTestId("loop-readonly-transcript");
    expect(within(log).getByText("n log n")).toBeTruthy();
    expect(screen.queryByTestId("tutor-conversation-loading")).toBeNull();
    expect(title()).toBe("Big-O practice");
  });
});
