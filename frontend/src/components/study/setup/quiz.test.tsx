// @vitest-environment jsdom
/**
 * The Study hub's Quiz tool: what its Start sends, and what its Change dialog
 * draws and sends. The pure rules are ./quizModel.test.ts.
 */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/study",
}));
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => "off", useFlagMap: () => ({ flags: {}, ready: true }) }));

const api = vi.hoisted(() => ({ config: vi.fn(), setup: vi.fn(), create: vi.fn(), createSet: vi.fn(), updateSet: vi.fn() }));
vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.config(...a),
  fetchQuizV2Setup: (...a: unknown[]) => api.setup(...a),
  createQuizV2Session: (...a: unknown[]) => api.create(...a),
  createQuizV2SourceSet: (...a: unknown[]) => api.createSet(...a),
  updateQuizV2SourceSet: (...a: unknown[]) => api.updateSet(...a),
}));
const docs = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/api", () => ({ getDocuments: vi.fn(() => Promise.resolve({ documents: docs.list })) }));

import { ApiError } from "@/lib/apiError";

import { CONFIG, DOCUMENTS, SETUP } from "../../quizV2/launcher/fixtures";
import { quizSetup } from "./quiz";
import type { QuizSettings } from "./quizModel";
import type { ToolContext } from "./types";
import { resetQuizToolData } from "./useQuizTool";

const onNavigate = vi.fn();
const ctx: ToolContext = {
  userId: "u1",
  courseId: "c1",
  courseLabel: "CS 111",
  exam: { id: "a1", title: "Midterm 1" },
  scopeConceptIds: ["n1", "n2"],
  returnTo: "/study?course=c1&exam=a1",
  onNavigate,
};

beforeEach(() => {
  resetQuizToolData();
  api.config.mockResolvedValue(CONFIG);
  api.setup.mockResolvedValue(SETUP);
  api.create.mockResolvedValue({ session_id: "s9", wanted: 12 });
  docs.list = [];
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const sent = () => api.create.mock.calls[0][1];

describe("quizSetup", () => {
  it("is the Quiz tool, its Start labelled Start quiz", () => {
    expect(quizSetup.id).toBe("quiz");
    expect(quizSetup.startLabel(quizSetup.defaults(ctx), ctx)).toBe("Start quiz");
    expect(quizSetup.Dialog).not.toBeNull();
  });

  it("the bar: the exam alone and placeholder rows, then the config's styles and lengths once read", async () => {
    const settings = quizSetup.defaults(ctx);
    expect(quizSetup.summary(settings, ctx)).toBe("Midterm 1");
    const before = quizSetup.rows(settings, ctx);
    expect(before.first.kind === "choice" && before.first.choices).toBeNull();
    const { result } = renderHook(() => quizSetup.useStart(settings, ctx));
    await waitFor(() => expect(quizSetup.summary(settings, ctx)).toMatch(/^Midterm 1 · \d+ concepts? · about \d+ min$/));
    const rows = quizSetup.rows(settings, ctx);
    const style = rows.first;
    expect(style.kind === "choice" && style.value).toBe("ai_next_exam");
    expect(style.kind === "choice" && style.choices?.find((c) => c.key === style.value)?.label).toBe("Best for next exam");
    expect(style.kind === "choice" && style.choices?.every((c) => c.icon)).toBe(true);
    const length = rows.second[0];
    expect(length.kind === "choice" && length.choices?.find((c) => c.key === length.value)?.label).toBe("12");
    expect(length.kind === "choice" && length.pick(settings, "quick").length).toBe("quick");
    expect(result.current.error).toBeNull();
  });

  it("Start sends one POST with the saved settings and leaves through the hub's fade", async () => {
    const settings: QuizSettings = { ...quizSetup.defaults(ctx), length: "quick", preset: "custom", types: ["short", "mc"] };
    const { result } = renderHook(() => quizSetup.useStart(settings, ctx));
    // Pressed before the read lands: it waits, then starts once.
    act(() => result.current.start());
    expect(result.current.busy).toBe(true);
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({
      course_id: "c1",
      entry: "hub_up_next",
      length: "quick",
      preset: "custom",
      types: ["mc", "short"],
      concepts: ["n1", "n2"],
      purpose: "Midterm 1",
    });
    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    const href = onNavigate.mock.calls[0][0] as string;
    expect(href).toMatch(/^\/quiz\/session\/s9\?/);
    const q = new URLSearchParams(href.split("?")[1]);
    expect(q.get("from")).toBe("link");
    expect(q.get("return")).toBe("/study?course=c1&exam=a1");
    // The lock holds while the page leaves.
    act(() => result.current.start());
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("says why it cannot start, and a refused start in words", async () => {
    const empty = { ...quizSetup.defaults(ctx), subject: { kind: "own" as const, concepts: ["nope"] } };
    const blocked = renderHook(() => quizSetup.useStart(empty, ctx));
    await waitFor(() => expect(blocked.result.current.error).toBe("Pick at least one concept."));
    blocked.unmount();

    api.create.mockRejectedValue(new ApiError("limit", 429, { code: "QUIZ_V2_RATE_LIMITED" }));
    const { result } = renderHook(() => quizSetup.useStart(quizSetup.defaults(ctx), ctx));
    await waitFor(() => expect(result.current.error).toBeNull());
    await waitFor(() => expect(api.config).toHaveBeenCalled());
    act(() => result.current.start());
    await waitFor(() => expect(result.current.error).toMatch(/^That's all the new quizzes for today\./));
    expect(result.current.busy).toBe(false);
  });
});

function Harness({ settings, onSave = vi.fn(), onClose = vi.fn() }: { settings?: QuizSettings; onSave?: (s: QuizSettings) => void; onClose?: () => void }) {
  const Dialog = quizSetup.Dialog!;
  return <Dialog open onClose={onClose} ctx={ctx} settings={settings ?? quizSetup.defaults(ctx)} onSave={onSave} />;
}

describe("the Change dialog", () => {
  it("draws the read in outline, then the form on the saved settings", async () => {
    render(<Harness settings={{ ...quizSetup.defaults(ctx), length: "deep" }} />);
    expect(screen.getByTestId("study-setup-quiz")).toBeTruthy();
    expect(screen.getByTestId("quiz-v2-setup-loading")).toBeTruthy();
    await screen.findByTestId("quiz-v2-setup");
    expect(screen.getByRole("heading", { name: "Start a quiz" })).toBeTruthy();
    expect(screen.getByText("CS 111")).toBeTruthy();
    expect(screen.getByTestId("quiz-v2-length-deep").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-subject-option-exam:midterm 1").getAttribute("aria-checked")).toBe("true");
    // One exam mix, never both, and the custom mix.
    const styles = within(screen.getByTestId("quiz-v2-style")).getAllByRole("radio").map((r) => r.textContent);
    expect(styles.join("|")).toMatch(/^Best for next exam.*\|Learn\|Custom mix/);
    expect(screen.getByTestId("quiz-v2-setup-summary").textContent).toBe("20 questions on Midterm 1 · 2 concepts");
  });

  it("a read that failed says so, with Try again", async () => {
    api.config.mockRejectedValue(new Error("down"));
    render(<Harness />);
    expect((await screen.findByTestId("quiz-v2-error")).getAttribute("data-code")).toBe("QUIZ_V2_SETUP_UNAVAILABLE");
    api.config.mockResolvedValue(CONFIG);
    fireEvent.click(screen.getByTestId("quiz-v2-error-retry"));
    await screen.findByTestId("quiz-v2-setup");
  });

  it("the custom mix needs two types, and sends them", async () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    fireEvent.click(await screen.findByTestId("quiz-v2-style-option-custom"));
    // Seeded with the mix the quiz had.
    expect(screen.getByTestId("quiz-v2-type-mc").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Pick at least two question types.");
    expect((screen.getByTestId("quiz-v2-setup-start") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ preset: "custom", types: ["mc", "short"], entry: "hub_up_next", concepts: ["n1", "n2"] });
    // What it started with is kept for the hub's chips.
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ preset: "custom", types: ["mc", "short"] })));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("My own pick: the concept picker, its count, and Pick at least one concept", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<Harness onSave={onSave} onClose={onClose} />);
    fireEvent.click(await screen.findByTestId("quiz-v2-subject-option-own"));
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Pick at least one concept.");
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("0 selected");
    fireEvent.click(screen.getByTestId("quiz-v2-advanced-concept-n3"));
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("1 selected");
    fireEvent.click(screen.getByTestId("study-setup-quiz-save"));
    expect(onSave).toHaveBeenCalledWith({ subject: { kind: "own", concepts: ["n3"] }, length: null, preset: null, types: [] });
    expect(onClose).toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("a failed start: Try again sends the same body, Change the mix returns to the form", async () => {
    api.create.mockRejectedValueOnce(new ApiError("x", 500, { code: "QUIZ_V2_GENERATION_FAILED" }));
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("quiz-v2-length-quick"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    expect((await screen.findByTestId("quiz-v2-error")).getAttribute("data-code")).toBe("QUIZ_V2_GENERATION_FAILED");
    fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
    expect(screen.getByTestId("quiz-v2-length-quick").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
    expect(api.create.mock.calls[1][1]).toEqual(api.create.mock.calls[0][1]);
  });

  it("Copy an exam's format: a Library file, read before the quiz, with the chosen length", async () => {
    docs.list = DOCUMENTS;
    api.createSet.mockResolvedValue({ id: "set1", questions: [{ id: "q1" }] });
    api.updateSet.mockResolvedValue({});
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("quiz-v2-length-deep"));
    fireEvent.click(screen.getByTestId("quiz-v2-twin-open"));
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Choose a file to copy.");
    fireEvent.click(await screen.findByTestId("quiz-v2-twin-file-d2"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    expect(await screen.findByTestId("quiz-v2-twin-reading")).toBeTruthy();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.createSet.mock.calls[0][1]).toEqual({ kind: "homework", document_ids: ["d2"], course_id: "c1" });
    expect(sent()).toMatchObject({ source_set_id: "set1", entry: "files", length: "deep", concepts: [], types: [] });
  });
});
