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
  getCourses: vi.fn(), listLoopSessionsFor: vi.fn(), resumeSession: vi.fn(), getLoopSessionStatus: vi.fn(),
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

import { ApiError, ChatStreamError } from "@/lib/api";
import { __resetFeedbackPacingForTests } from "@/lib/feedbackPacing";
import { markNoteCardShown } from "@/lib/crisisSupport";
import { BANNED_STUDENT_TERMS } from "@/lib/learningCopy";
import { LoopLearn } from "./LoopLearn";
import { PROBE_PHASE_OPENERS } from "./loopHistory";
import crisisFixture from "@/test-utils/crisisSupport.json";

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
  Object.values(toast).forEach((f) => f.mockReset());
  __resetFeedbackPacingForTests();
  localStorage.clear();
  sessionStorage.clear();
  api.getCourses.mockResolvedValue({ courses: [course] });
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
    fireEvent.click(screen.getByTestId("loop-new-session"));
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
    expect(await within(page).findByText("No material yet.")).toBeTruthy();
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
    expect(screen.getByTestId("tutor-attach").getAttribute("href")).toBe("/library");
    expect(screen.getByTestId("tutor-side-review").getAttribute("href")).toBe("/study");
  });
});

describe("F6 — the phone's drawer is a modal dialog; Hide hands focus back", () => {
  it("is a dialog that makes the page inert, keeps Tab inside, and returns focus on Hide, Escape or the scrim", async () => {
    viewport.mobile = true;
    await resumedTeach();
    const toggle = screen.getByTestId("tutor-sidebar-show");
    for (const close of ["hide", "escape", "scrim"] as const) {
      fireEvent.click(toggle);
      const drawer = await screen.findByRole("dialog", { name: "Tutor sessions" });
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

describe("F11b — the due line counts the reviews that are due", () => {
  it("the sidebar shows the review queue's count, and New session offers Review", async () => {
    api.getReviewSummary.mockResolvedValue(summary(2, 1));
    await resumedTeach();
    await waitFor(() => expect(screen.getByTestId("tutor-side-review-count").textContent).toBe("3 due"));
    expect(api.getReviewSummary).toHaveBeenCalledWith("u1");
    fireEvent.click(screen.getByTestId("loop-new-session"));
    fireEvent.click(await screen.findByTestId("chat-suggest-review"));
    expect(router.push).toHaveBeenCalledWith("/study");
  });

  it("nothing due: the sidebar shows no count and New session offers no Review", async () => {
    retention.courseIds = ["c1"]; // a retention check is not a review
    await resumedTeach();
    await waitFor(() => expect(api.getReviewSummary).toHaveBeenCalled());
    expect(screen.getByTestId("tutor-side-review")).toBeTruthy();
    expect(screen.queryByTestId("tutor-side-review-count")).toBeNull();
    fireEvent.click(screen.getByTestId("loop-new-session"));
    await screen.findByTestId("chat-home");
    expect(screen.queryByTestId("chat-suggest-review")).toBeNull();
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
    await waitFor(() => expect(page.textContent).toContain("Week 3 slides.pptx"));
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
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER, crisis_support: crisisFixture, crisis_support_alongside: true });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    render(<LoopLearn />);
    await waitFor(() => expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Week 3 notes", "", undefined, "note-1", false));
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(await screen.findByTestId("loop-probe-item")).toBeTruthy(); // the session opened
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("s9");
  });

  it("the card the notetaker just showed does not pop up again", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    markNoteCardShown("note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER, crisis_support: crisisFixture, crisis_support_alongside: true });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-probe-item")).toBeTruthy();
    expect(screen.queryByTestId("crisis-support-card")).toBeNull();
  });

  it("a refused start that carries the card shows it beside the error (crisis-support.md)", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockRejectedValue(new ApiError("Too many requests", 429, { body: { detail: "Too many requests", crisis_support: crisisFixture, crisis_support_alongside: true } }));
    render(<LoopLearn />);
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(await screen.findByTestId("loop-start-error")).toBeTruthy(); // and the start offers its retry
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
  });

  it("a refused start whose card the notetaker just showed does not pop it up again", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    markNoteCardShown("note-1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockRejectedValue(new ApiError("Too many requests", 429, { body: { detail: "Too many requests", crisis_support: crisisFixture, crisis_support_alongside: true } }));
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-start-error")).toBeTruthy();
    expect(screen.queryByTestId("crisis-support-card")).toBeNull();
  });

  it("a start on any other topic does not name the note", async () => {
    search.params = new URLSearchParams("topic=Week%203%20notes&note=note-1");
    await resumedTeach("Sorting");
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER });
    api.nextLoopProbe.mockResolvedValue(probeItem);
    fireEvent.click(screen.getByTestId("loop-new-session"));
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "Intro CS" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    await waitFor(() => expect(api.startLoopSession).toHaveBeenCalled());
    expect(api.startLoopSession.mock.calls[0][5]).toBeNull();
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
    render(<LoopLearn />);
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "Intro CS" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    fireEvent.click(await screen.findByTestId("loop-plan-approve"));
    const log = await screen.findByTestId("tutor-messages");
    await waitFor(() => expect(log.textContent).toContain("Here's today's plan. Quick reviews come first, then what's new, then practice."));
    expect(log.textContent).toContain("1. Stacks — Quick review");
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
    await resumedTeach();
    fireEvent.click(screen.getByTestId("loop-close-button"));
    const headline = await screen.findByTestId("loop-close-headline");
    expect(headline.textContent).toContain("moved up to Developing");
    await waitFor(() => expect(headline).toHaveFocus()); // it replaces the lesson (A135)
    expect(screen.queryByTestId("loop-close-retention-link")).toBeNull();
  });
});

describe("Tutor redesign phase 4 — the rebuilt plan", () => {
  it("says where the student starts, labels each concept once, and Change goal opens the goal editor in place of Edit goal", async () => {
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
  it("lists the approved plan once, and Review is the sidebar's with the queue's count", async () => {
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
    expect(within(panel).queryByTestId("tutor-side-review")).toBeNull();
    expect(await screen.findByTestId("tutor-side-review-count")).toHaveTextContent("7 due");
  });
});

describe("Just ask a question: an ungraded chat", () => {
  it("starts with the just_ask origin, runs no check-in, and offers no Check me", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: "Ask me anything about this course. Nothing here is graded." });
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("chat-suggest-ask"));
    await waitFor(() => expect(screen.getByTestId("loop-phase").getAttribute("data-phase")).toBe("teach"));
    expect(api.startLoopSession.mock.calls[0][6]).toBe(true); // the origin
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
  });

  it("a resumed just-ask session stays ungraded", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ ungraded: true }));
    await resumedTeach();
    expect(screen.queryByTestId("loop-check-me")).toBeNull();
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

  it("'Start with X' retries on X", async () => {
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("chat-suggest-concept"));
    fireEvent.click(await screen.findByTestId("loop-start-retry"));
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession.mock.calls.map((c) => c[2])).toEqual(["Recursion", "Recursion"]);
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
    fireEvent.click(await screen.findByTestId("tutor-recent-old"));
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
    expect((await screen.findByTestId("loop-check-prompt")).textContent).toContain("Recursion");
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "n == 0" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    const banner = await screen.findByTestId("loop-verdict");
    expect(banner.textContent).not.toContain("· check"); // the verdict has no eyebrow (subtract pass)
    expect(screen.getByTestId("loop-continue").textContent).toBe("Continue"); // the next step is Continue's
    expect(screen.getByTestId("tutor-learn-progress").textContent).toBe("2 of 2");
    openArtifacts();
    fireEvent.click(await screen.findByTestId("artifact-row-plan"));
    const current = (await screen.findByTestId("artifact-plan")).querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain("Stacks");
    await waitFor(() => expect((screen.getByTestId("loop-check-me") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("loop-check-me"));
    const livePrompt = () => liveCheck()!.querySelector<HTMLElement>('[data-testid="loop-check-prompt"]')!;
    await waitFor(() => expect(livePrompt().getAttribute("data-question-hash")).toBe("qh8"));
    expect(livePrompt().textContent).toContain("Stacks");
    expect(livePrompt().textContent).not.toContain("Recursion");
  });

  it("Check me that moved past a concept with no check names the concept it posed on", async () => {
    api.getLoopSessionStatus.mockResolvedValue(status({ approved_plan: plan2(0) }));
    api.nextLoopCheck.mockResolvedValue({ phase: "check", check: pose, approved_plan: plan2(1) });
    await resumedTeach();
    fireEvent.click(await screen.findByTestId("loop-check-me"));
    expect((await screen.findByTestId("loop-check-prompt")).textContent).toContain("Stacks");
    expect(screen.getByTestId("tutor-learn-progress").textContent).toBe("2 of 2");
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
    expect(screen.getByTestId("tutor-learn-progress").textContent).toBe("1 of 2");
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
    render(<LoopLearn />);
    await screen.findByText("welcome back");
    fireEvent.click(screen.getByTestId("loop-new-session"));
    fireEvent.change(await screen.findByTestId("chat-home-box-input"), { target: { value: "Intro CS" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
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
    const row = await screen.findByTestId("loop-session-old");
    expect(row.textContent).toContain("in progress");
    fireEvent.click(row);
    await screen.findByText("about the quiz");
    expect(api.listLoopSessionsFor).toHaveBeenLastCalledWith("u1", "c1", "old");
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("old");
    expect(screen.queryByTestId("loop-readonly-transcript")).toBeNull();
    expect(screen.getByTestId("loop-close-button")).toBeTruthy(); // it can be wrapped up from its own course
  });
});

describe("K05 — a link or button about one concept starts a session on that concept", () => {
  const node = { id: "n1", concept_name: "Recursion", mastery_tier: "struggling", mastery_score: 0.2, is_subject_root: false, subject: "Intro CS", course_id: "c1" };
  const onRecursion = { text: "", target_node_ids: ["n1"] };
  beforeEach(() => {
    api.getGraph.mockResolvedValue({ nodes: [node], edges: [], stats: {} });
    api.startLoopSession.mockResolvedValue({ session_id: "s9", initial_message: OPENER, goal: onRecursion });
    api.nextLoopProbe.mockResolvedValue(probeItem);
  });

  it("'Start with X' on the Tutor home starts a session whose goal is X", async () => {
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    render(<LoopLearn />);
    fireEvent.click(await screen.findByTestId("chat-suggest-concept"));
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Recursion", "", onRecursion, null, false);
    expect(screen.getByTestId("loop-phase").dataset.goal).toContain("Recursion");
  });

  it("a map or quiz link (?concept= with its course) starts a session on its concept", async () => {
    search.params = new URLSearchParams("topic=Recursion&concept=n1&course=c1&mode=socratic");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    render(<LoopLearn />);
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Recursion", "socratic", onRecursion, null, false);
  });

  it("Send to tutor's link (its note's linked concepts) starts a session on all of them", async () => {
    search.params = new URLSearchParams("topic=Week%203&course=c1&note=note1&concept=n1%2Cn2");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    render(<LoopLearn />);
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Week 3", "", { text: "", target_node_ids: ["n1", "n2"] }, "note1", false);
  });

  it("a link with no course to scope the concept to still starts on the whole course", async () => {
    search.params = new URLSearchParams("topic=Recursion&concept=n1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    render(<LoopLearn />);
    await screen.findByTestId("loop-probe-item");
    expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Recursion", "", undefined, null, false);
  });

  it("'Start a session on X' while another session is open starts on X", async () => {
    search.params = new URLSearchParams("topic=Recursion&concept=n1&course=c1");
    api.closeLoopSession.mockResolvedValue({ close: closeRecord, model_written: false, close_phase: "teach" });
    await resumedTeach("Sorting");
    fireEvent.click(await screen.findByTestId("loop-topic-start"));
    await waitFor(() => expect(api.startLoopSession).toHaveBeenCalledWith("u1", "c1", "Recursion", "", onRecursion, null, false));
  });

  it("a concept the course no longer has opens the goal editor with the reason, not a retry that fails again", async () => {
    search.params = new URLSearchParams("topic=Recursion&concept=gone&course=c1");
    api.listLoopSessionsFor.mockResolvedValue(listed([]));
    const refused = "Choose target concepts from this course";
    api.startLoopSession.mockRejectedValue(new ApiError(JSON.stringify({ detail: refused }), 422, { body: { detail: refused } }));
    render(<LoopLearn />);
    expect(await screen.findByTestId("loop-goal-save")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(refused);
    expect(screen.queryByTestId("loop-start-error")).toBeNull();
    expect(api.nextLoopProbe).not.toHaveBeenCalled();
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
    expect(card.querySelector(".chip")?.textContent).toBe("Correct, half credit");
    expect(screen.getByTestId("loop-verdict-credit").textContent).toBe(
      "You used a hint, so this counts half toward Recursion. Try the next one on your own.",
    );
    expect(screen.getByTestId("loop-verdict-skill").textContent).toBe("Recursion: Developing"); // its first measurement
    expect(screen.getByTestId("loop-continue").textContent).toBe("Continue");
  });

  it("a confident miss: Not quite, why the next step waits, and Continue counts the hold down", async () => {
    const card = await answer({
      verdict: "not_yet", feedback_dwell_ms: 6000,
      learner_state: [{ node_id: "n1", p_known: 0.2, band: "novice" }],
    });
    expect(card.querySelector(".chip")?.textContent).toBe("Not quite");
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
    expect(banner.textContent).toContain("Correct");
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
    expect(banner.querySelector(".chip")?.textContent).toBe("Correct, part credit");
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
    expect((await answerCorrect("full")).querySelector(".chip")?.textContent).toBe("Correct");
    expect(screen.queryByTestId("loop-verdict-credit")).toBeNull();
    cleanup();
    expect((await answerCorrect()).querySelector(".chip")?.textContent).toBe("Correct");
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
  it("the activated check, the reply and the materials note stay after Stop; nothing is marked interrupted", async () => {
    const gate = deferred<void>();
    api.streamLoopChat.mockImplementation(async (_s: string, _u: string, _m: string, h: { onToken?: (d: string) => void; signal?: AbortSignal }) => {
      h.onToken?.("Here is the idea");
      await gate.promise; // done has arrived; the pacer is still revealing it
      expect(h.signal?.aborted).toBe(true); // Stop was pressed meanwhile
      return turn({ reply: "Here is the idea. Now try this one.", phase: "teach", check: pose, materials_unavailable: true });
    });
    await resumedTeach();
    fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: "explain it" } });
    fireEvent.click(screen.getByTestId("tutor-send"));
    fireEvent.click(await screen.findByTestId("tutor-stop"));
    await act(async () => gate.resolve());
    expect((await screen.findByTestId("loop-check-prompt")).getAttribute("data-question-hash")).toBe("qh7");
    expect(screen.getByText("Here is the idea. Now try this one.")).toBeTruthy();
    expect(screen.getByTestId("loop-notices").textContent).toContain("course materials are temporarily unavailable");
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
    fireEvent.click(within(side).getByTestId("tutor-session-rename-old"));
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Big-O review" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(api.renameSession).toHaveBeenCalledWith("old", "u1", "Big-O review"));
    expect(await within(side).findByText("Big-O review")).toBeTruthy();
    expect(within(side).queryByText("Big-O practice")).toBeNull();
  });

  it("Escape leaves the name as it was", async () => {
    const side = await sidebar();
    fireEvent.click(within(side).getByTestId("tutor-session-rename-old"));
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Nope" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(within(side).getByText("Big-O practice")).toBeTruthy();
    expect(api.renameSession).not.toHaveBeenCalled();
  });

  it("puts the name back and says so when the rename fails", async () => {
    api.renameSession.mockRejectedValue(new Error("nope"));
    const side = await sidebar();
    fireEvent.click(within(side).getByTestId("tutor-session-rename-old"));
    const input = within(side).getByTestId("tutor-session-name-old");
    fireEvent.change(input, { target: { value: "Big-O review" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(await within(side).findByText("Big-O practice")).toBeTruthy();
  });

  it("deletes after a confirm; deleting the open one leaves nothing of it on screen and goes home", async () => {
    api.deleteSession.mockResolvedValue({ deleted: true });
    const side = await sidebar();
    fireEvent.click(within(side).getByTestId("tutor-session-delete-s2"));
    expect(api.deleteSession).not.toHaveBeenCalled(); // the first click only arms it
    fireEvent.click(within(side).getByTestId("tutor-session-delete-s2"));
    await waitFor(() => expect(api.deleteSession).toHaveBeenCalledWith("s2", "u1"));
    await waitFor(() => expect(within(side).queryByTestId("tutor-session-row-s2")).toBeNull());
    expect(screen.getByTestId("loop-phase").getAttribute("data-session-id")).toBe("");
    expect(screen.getByTestId("loop-phase").getAttribute("data-view")).toBe("home");
    expect(toast.success).toHaveBeenCalledWith("Session deleted.");
  });
});
