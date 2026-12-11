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

describe("the More options dialog", () => {
  it("draws the read in outline, then one column: Concepts, Question mix, Copy an exam's format", async () => {
    render(<Harness settings={{ ...quizSetup.defaults(ctx), length: "deep" }} />);
    expect(screen.getByTestId("study-setup-quiz")).toBeTruthy();
    expect(screen.getByTestId("quiz-v2-setup-loading")).toBeTruthy();
    await screen.findByTestId("quiz-v2-setup");
    expect(screen.getByRole("dialog", { name: "Quiz options" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Quiz options" })).toBeTruthy();
    expect(screen.getByTestId("study-setup-quiz-from").textContent).toBe("Starts from Midterm 1, as picked on the Study page");
    // Follows the hub, with its concept count at the bar's length.
    const follow = screen.getByTestId("study-setup-quiz-concepts-option-follow");
    expect(follow.getAttribute("aria-checked")).toBe("true");
    expect(follow.textContent).toBe("Follow the Study pageMidterm 1 · 2 concepts");
    expect(screen.getByTestId("study-setup-quiz-concepts-option-own").textContent).toBe("My own pickChoose concepts");
    // The style's mix names the bar's style.
    expect(screen.getByTestId("study-setup-quiz-mix-option-style").textContent).toBe("The style's mixBest for next exam");
    expect(screen.getByTestId("study-setup-quiz-mix-option-style").getAttribute("aria-checked")).toBe("true");
    // The bar's settings are not repeated here; nor is "Your quiz".
    expect(screen.queryByTestId("quiz-v2-style")).toBeNull();
    expect(screen.queryByTestId("quiz-v2-length")).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Your quiz" })).toBeNull();
    expect(screen.queryByTestId("quiz-v2-twin")).toBeNull();
    expect(screen.getByTestId("quiz-v2-setup-summary").textContent).toBe("20 questions on Midterm 1 · about 23 min");
  });

  it("the Concepts tiles are a radio group with arrow keys", async () => {
    render(<Harness />);
    const follow = await screen.findByTestId("study-setup-quiz-concepts-option-follow");
    fireEvent.keyDown(follow, { key: "ArrowRight" });
    const own = screen.getByTestId("study-setup-quiz-concepts-option-own");
    expect(own.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(own);
    expect(screen.getByTestId("study-setup-quiz-own")).toBeTruthy();
    fireEvent.keyDown(own, { key: "ArrowLeft" });
    expect(screen.getByTestId("study-setup-quiz-concepts-option-follow").getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByTestId("study-setup-quiz-own")).toBeNull();
  });

  it("a read that failed says so, with Try again", async () => {
    api.config.mockRejectedValue(new Error("down"));
    render(<Harness />);
    expect((await screen.findByTestId("quiz-v2-error")).getAttribute("data-code")).toBe("QUIZ_V2_SETUP_UNAVAILABLE");
    api.config.mockResolvedValue(CONFIG);
    fireEvent.click(screen.getByTestId("quiz-v2-error-retry"));
    await screen.findByTestId("quiz-v2-setup");
  });

  it("the custom mix needs two types, and sends them with the bar's length", async () => {
    const onSave = vi.fn();
    render(<Harness settings={{ ...quizSetup.defaults(ctx), length: "quick" }} onSave={onSave} />);
    fireEvent.click(await screen.findByTestId("study-setup-quiz-mix-option-custom"));
    // Seeded with the style's mix.
    expect(screen.getByTestId("quiz-v2-type-mc").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-type-short").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Pick at least two question types.");
    expect((screen.getByTestId("quiz-v2-setup-start") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("study-setup-quiz-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ preset: "custom", length: "quick", types: ["mc", "short"], entry: "hub_up_next", concepts: ["n1", "n2"] });
    // What it started with is kept for the hub's chips.
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ preset: "custom", types: ["mc", "short"], length: "quick" })));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("The style's mix goes back to the style the bar set", async () => {
    const onSave = vi.fn();
    render(<Harness settings={{ ...quizSetup.defaults(ctx), preset: "learn" }} onSave={onSave} />);
    expect((await screen.findByTestId("study-setup-quiz-mix-option-style")).textContent).toBe("The style's mixLearn");
    fireEvent.click(screen.getByTestId("study-setup-quiz-mix-option-custom"));
    expect(screen.getByTestId("quiz-v2-type-short").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-type-mc").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("study-setup-quiz-mix-option-style"));
    expect(screen.queryByTestId("quiz-v2-types")).toBeNull();
    fireEvent.click(screen.getByTestId("study-setup-quiz-save"));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ preset: "learn" }));
  });

  it("My own pick: concepts by unit with their mastery, N of M, Select all and Clear, then Save for next time", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<Harness onSave={onSave} onClose={onClose} />);
    fireEvent.click(await screen.findByTestId("study-setup-quiz-concepts-option-own"));
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Pick at least one concept.");
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("0 of 4 picked");
    expect(screen.getByRole("group", { name: "Unit 1" })).toBeTruthy();
    expect(screen.getByTestId("quiz-v2-advanced-concept-n2").textContent).toBe("Loops50%");
    expect(screen.getByTestId("quiz-v2-advanced-concept-n4").textContent).toBe("HashingNew");
    fireEvent.click(screen.getByTestId("study-setup-quiz-select-all"));
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("4 of 4 picked");
    expect(screen.getByTestId("study-setup-quiz-concepts-option-own").textContent).toBe("My own pick4 picked");
    fireEvent.click(screen.getByTestId("quiz-v2-advanced-clear"));
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("0 of 4 picked");
    fireEvent.click(screen.getByTestId("quiz-v2-advanced-concept-n3"));
    expect(screen.getByTestId("quiz-v2-advanced-concept-n3").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-setup-summary").textContent).toBe("12 questions on your 1 concept · about 14 min");
    fireEvent.click(screen.getByTestId("study-setup-quiz-save"));
    expect(onSave).toHaveBeenCalledWith({ subject: { kind: "own", concepts: ["n3"] }, length: null, preset: null, types: [] });
    expect(onClose).toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("My own pick: a Library file ticks the concepts it covers", async () => {
    docs.list = DOCUMENTS;
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("study-setup-quiz-concepts-option-own"));
    fireEvent.click(await screen.findByTestId("quiz-v2-advanced-file-d2"));
    expect(screen.getByTestId("quiz-v2-advanced-concept-n2").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-advanced-concept-n3").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-advanced-count").textContent).toBe("2 of 4 picked");
    // A file with no concepts cannot be ticked.
    expect(screen.getByTestId("quiz-v2-advanced-file-d3").getAttribute("aria-disabled")).toBe("true");
  });

  it("Follow the Study page drops a hand pick, and Start sends the hub's concepts", async () => {
    const onSave = vi.fn();
    render(<Harness settings={{ ...quizSetup.defaults(ctx), subject: { kind: "own", concepts: ["n4"] } }} onSave={onSave} />);
    expect((await screen.findByTestId("study-setup-quiz-concepts-option-own")).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-advanced-concept-n4").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("study-setup-quiz-concepts-option-follow"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ concepts: ["n1", "n2"], purpose: "Midterm 1" });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ subject: { kind: "exam", id: "a1", title: "Midterm 1" } })));
  });

  it("a failed start: Try again sends the same body, Change the mix returns to the form", async () => {
    api.create.mockRejectedValueOnce(new ApiError("x", 500, { code: "QUIZ_V2_GENERATION_FAILED" }));
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("study-setup-quiz-mix-option-custom"));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    expect((await screen.findByTestId("quiz-v2-error")).getAttribute("data-code")).toBe("QUIZ_V2_GENERATION_FAILED");
    fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
    expect(screen.getByTestId("study-setup-quiz-mix-option-custom").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
    expect(api.create.mock.calls[1][1]).toEqual(api.create.mock.calls[0][1]);
  });

  it("the day's limit has no Try again", async () => {
    api.create.mockRejectedValue(new ApiError("limit", 429, { code: "QUIZ_V2_RATE_LIMITED" }));
    render(<Harness />);
    fireEvent.click(await screen.findByTestId("quiz-v2-setup-start"));
    expect((await screen.findByTestId("quiz-v2-error")).getAttribute("data-code")).toBe("QUIZ_V2_RATE_LIMITED");
    expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
  });

  it("Cancel closes without saving", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<Harness onSave={onSave} onClose={onClose} />);
    fireEvent.click(await screen.findByTestId("study-setup-quiz-cancel"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("Copy an exam's format: a disclosure, a Library file and what it is, read before the quiz, nothing closes meanwhile", async () => {
    docs.list = DOCUMENTS;
    api.createSet.mockResolvedValue({ id: "set1", questions: [{ id: "q1" }] });
    api.updateSet.mockResolvedValue({});
    let finishRead: () => void = () => {};
    api.updateSet.mockReturnValue(new Promise<void>((resolve) => { finishRead = resolve; }));
    const onClose = vi.fn();
    render(<Harness settings={{ ...quizSetup.defaults(ctx), length: "deep" }} onClose={onClose} />);
    const open = await screen.findByTestId("quiz-v2-twin-open");
    expect(open.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("quiz-v2-setup-why").textContent).toBe("Choose a file to copy.");
    expect(screen.queryByTestId("quiz-v2-twin-kind")).toBeNull();
    fireEvent.click(await screen.findByTestId("quiz-v2-twin-file-d2"));
    expect(screen.getByTestId("quiz-v2-twin-file-d2").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("quiz-v2-setup-summary").textContent).toBe("Up to 20 questions in the format of Homework 2.pdf");
    // "It is a": the file's own category until the student says otherwise.
    const kind = screen.getByTestId("quiz-v2-twin-kind");
    expect(within(kind).getByRole("radio", { name: "Homework" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(kind).getByRole("radio", { name: "Past exam" }));
    fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
    expect(await screen.findByTestId("quiz-v2-twin-reading")).toBeTruthy();
    // The hold: close, Cancel and Escape all wait for the read.
    expect((screen.getByTestId("study-setup-quiz-close") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("study-setup-quiz-cancel") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finishRead());
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.createSet.mock.calls[0][1]).toEqual({ kind: "exam", document_ids: ["d2"], course_id: "c1" });
    expect(sent()).toMatchObject({ source_set_id: "set1", entry: "files", length: "deep", concepts: [], types: [] });
  });
});
