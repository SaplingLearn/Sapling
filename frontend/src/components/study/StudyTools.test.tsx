// @vitest-environment jsdom
/**
 * The Study tools' Quiz box Adjust: the Quizzes page's setup, opened in a
 * dialog over the hub instead of a trip to /quiz. It reads nothing until the
 * first Adjust, opens on the exam the hub has selected, and a start goes to
 * the session through the hub's fade, with its way back to this page.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const replace = vi.fn();
const router = { push, replace };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/study",
  useSearchParams: () => new URLSearchParams("course=c1"),
}));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
const flags = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags.values[key] ?? "off",
  useFlagMap: () => ({ flags: flags.values, ready: true }),
}));

const api = vi.hoisted(() => ({
  config: vi.fn(),
  setup: vi.fn(),
  reviews: vi.fn(),
  create: vi.fn(),
  documents: vi.fn(),
}));
vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.config(...a),
  fetchQuizV2Setup: (...a: unknown[]) => api.setup(...a),
  fetchQuizV2Reviews: (...a: unknown[]) => api.reviews(...a),
  createQuizV2Session: (...a: unknown[]) => api.create(...a),
  createQuizV2SourceSet: vi.fn(),
  updateQuizV2SourceSet: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ getDocuments: (...a: unknown[]) => api.documents(...a) }));

import { ApiError } from "@/lib/apiError";
import { CONFIG, DOCUMENTS, NOTHING_DUE, SETUP } from "../quizV2/launcher/fixtures";
import { StudyTools, type StudyToolsProps } from "./StudyTools";

const leaveTo = vi.fn();
const NAV: StudyToolsProps["nav"] = {
  toolHome: tool => `/${tool}?course=c1`,
  cardsHref: () => "/flashcards?course=c1&start=1",
  leaveTo,
};

function renderTools(over: Partial<StudyToolsProps> = {}) {
  const props: StudyToolsProps = {
    nav: NAV,
    quizShown: true,
    courseId: "c1",
    courseLabel: "CS 111",
    topics: [],
    scope: null,
    exam: { id: "a1", title: "Midterm 1" },
    records: { attempts: [], quizSessions: [], guides: [] },
    cardCount: new Map(),
    learnerNext: null,
    today: new Date(2026, 10, 8, 12),
    ...over,
  };
  return render(<StudyTools {...props} />);
}

const adjust = async () => {
  fireEvent.click(screen.getByTestId("study-quiz-adjust"));
  return screen.findByTestId("quiz-v2-setup");
};

beforeEach(() => {
  flags.values = {};
  api.config.mockResolvedValue(CONFIG);
  api.setup.mockResolvedValue(SETUP);
  api.reviews.mockResolvedValue(NOTHING_DUE);
  api.create.mockResolvedValue({ session_id: "qs_1", wanted: 12 });
  api.documents.mockResolvedValue({ documents: DOCUMENTS });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the Quiz box's Adjust", () => {
  it("is a button that reads nothing until pressed, then opens the setup over the hub", async () => {
    renderTools();
    const button = screen.getByTestId("study-quiz-adjust");
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveTextContent("Adjust");
    expect(api.config).not.toHaveBeenCalled();
    expect(api.setup).not.toHaveBeenCalled();

    fireEvent.click(button);
    // A dialog at once, in outline while the course's concepts are read.
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Adjust your quiz");
    expect(screen.getByTestId("quiz-v2-setup-loading")).toBeInTheDocument();
    const setup = await screen.findByTestId("quiz-v2-setup");
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Adjust your quiz");
    expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
    // Every choice of the Quizzes page's Start card.
    for (const id of ["quiz-v2-subject", "quiz-v2-length", "quiz-v2-style", "quiz-v2-advanced-open", "quiz-v2-twin-open", "quiz-v2-setup-start"]) {
      expect(within(setup).getByTestId(id)).toBeInTheDocument();
    }
    // The card alone (owner, 2026-12-10): no Due for review, and "Start a
    // quiz" names the card for assistive tech only, never read for it.
    expect(within(setup).queryByTestId("quiz-v2-due-card")).toBeNull();
    expect(within(setup).getByRole("heading", { name: "Start a quiz" })).toHaveClass("sr-only");
    expect(api.reviews).not.toHaveBeenCalled();
    // Still the hub: nothing navigated.
    expect(leaveTo).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("starts reading its setup as the pointer reaches it, so the press finds it ready", async () => {
    renderTools();
    const button = screen.getByTestId("study-quiz-adjust");
    fireEvent.pointerEnter(button);
    // Read, but nothing opened.
    await waitFor(() => expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {});
    fireEvent.click(button);
    // Straight to the setup: no stand-in in between.
    expect(screen.queryByTestId("quiz-v2-setup-loading")).toBeNull();
    expect(screen.getByTestId("quiz-v2-setup")).toBeInTheDocument();
  });

  it("opens on the exam the hub has selected, its title matched spaces and case aside", async () => {
    renderTools({ exam: { id: "a1", title: " midterm  1 " } });
    await adjust();
    expect(screen.getByTestId("quiz-v2-subject-option-exam:Midterm 1")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("quiz-v2-setup-summary")).toHaveTextContent(/^2 concepts/);
  });

  it("opens on the whole course with no exam selected, or one the concepts do not name", async () => {
    renderTools({ exam: null });
    await adjust();
    expect(screen.getByTestId("quiz-v2-subject-option-course")).toHaveAttribute("aria-checked", "true");
    cleanup();
    renderTools({ exam: { id: "a9", title: "Quiz 7" } });
    await adjust();
    expect(screen.getByTestId("quiz-v2-subject-option-course")).toHaveAttribute("aria-checked", "true");
  });

  it("starts the quiz it shows and leaves for the session through the hub's fade, coming back to Study", async () => {
    renderTools();
    await adjust();
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toBe("u1");
    expect(api.create.mock.calls[0][1]).toMatchObject({
      course_id: "c1",
      concepts: ["n1", "n2"],
      purpose: "Midterm 1",
      // The Study page's own entry, as its Start quiz link records it.
      entry: "hub_up_next",
    });
    await waitFor(() => expect(leaveTo).toHaveBeenCalledTimes(1));
    const href = new URL(leaveTo.mock.calls[0][0], "http://x");
    expect(href.pathname).toBe("/quiz/session/qs_1");
    expect(href.searchParams.get("from")).toBe("link");
    expect(href.searchParams.get("return")).toBe("/study?course=c1&exam=a1");
    expect(href.searchParams.get("course")).toBe("c1");
    expect(replace).not.toHaveBeenCalled();
  });

  it("reaches Pick concepts and Copy an exam, whose Cancel comes back to the setup", async () => {
    renderTools();
    await adjust();
    fireEvent.click(screen.getByTestId("quiz-v2-advanced-open"));
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Pick concepts");
    // Library is read once the panel is open, and only then.
    await waitFor(() => expect(api.documents).toHaveBeenCalledWith("u1"));
    fireEvent.click(screen.getByTestId("quiz-v2-advanced-cancel"));
    expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("quiz-v2-twin-open"));
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Copy an exam's format");
  });

  it("closes, and opens again without reading again", async () => {
    renderTools();
    await adjust();
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await adjust();
    expect(api.config).toHaveBeenCalledTimes(1);
    expect(api.setup).toHaveBeenCalledTimes(1);
  });

  it("shows a failed start in the dialog, and Change the mix goes back to the setup", async () => {
    api.create.mockRejectedValue(new ApiError("slow down", 429, { code: "QUIZ_V2_RATE_LIMITED" }));
    renderTools();
    await adjust();
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    const alert = await screen.findByTestId("quiz-v2-error");
    expect(alert).toHaveAttribute("data-code", "QUIZ_V2_RATE_LIMITED");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByTestId("quiz-v2-setup")).toBeNull();
    fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
    expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
    expect(screen.getByTestId("quiz-v2-subject-option-exam:Midterm 1")).toHaveAttribute("aria-checked", "true");
    expect(leaveTo).not.toHaveBeenCalled();
  });

  it("says the setup could not load, and reads it again on Try again", async () => {
    api.setup.mockRejectedValueOnce(new Error("offline"));
    renderTools();
    fireEvent.click(screen.getByTestId("study-quiz-adjust"));
    fireEvent.click(await screen.findByTestId("quiz-v2-error-retry"));
    expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
    expect(api.setup).toHaveBeenCalledTimes(2);
  });

  it("is not there while hide_quiz hides the Quiz box", () => {
    renderTools({ quizShown: false });
    expect(screen.queryByTestId("study-quiz-adjust")).toBeNull();
  });
});
