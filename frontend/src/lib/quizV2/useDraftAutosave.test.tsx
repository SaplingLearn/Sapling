// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/apiError";

import { DRAFT_SAVE_MS, useQuizV2DraftAutosave } from "./useDraftAutosave";
import type { QuizV2State } from "./machine";

const save = vi.hoisted(() => vi.fn());
vi.mock("./api", () => ({ saveQuizV2Progress: (...a: unknown[]) => save(...a) }));

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  save.mockResolvedValue({ saved: true, version: 2 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Watched = Parameters<typeof useQuizV2DraftAutosave>[1];

function watched(over: Partial<Watched> = {}): Watched {
  return {
    sessionId: "qs_1",
    phase: "answering",
    draft: { text: "Crossing over" },
    wager: "fairly",
    version: 2,
    stale: false,
    items: [{ id: "qi_3" }] as QuizV2State["items"],
    index: 0,
    ...over,
  };
}

function mount(first: Watched, dispatch = vi.fn()) {
  const hook = renderHook(({ state }) => useQuizV2DraftAutosave("u1", state, dispatch), {
    initialProps: { state: first },
  });
  return { ...hook, dispatch };
}

it("sends the draft a few seconds after the last change", () => {
  mount(watched());
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS - 1));
  expect(save).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(1));
  expect(save).toHaveBeenCalledWith("u1", "qs_1", {
    item_id: "qi_3", draft: { text: "Crossing over" }, wager: "fairly", version: 2,
  });
});

it("waits for the typing to stop, and sends the latest", () => {
  const { rerender } = mount(watched({ draft: { text: "Cross" } }));
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS - 500));
  rerender({ state: watched({ draft: { text: "Crossing over" } }) });
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS - 500));
  expect(save).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(500));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][2].draft).toEqual({ text: "Crossing over" });
});

it("sends at once when the tab loses focus", () => {
  mount(watched());
  act(() => void window.dispatchEvent(new Event("blur")));
  expect(save).toHaveBeenCalledTimes(1);
  // And not a second time when the timer comes round.
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS));
  expect(save).toHaveBeenCalledTimes(1);
});

it("sends nothing when there is nothing written", () => {
  mount(watched({ draft: null }));
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS));
  act(() => void window.dispatchEvent(new Event("blur")));
  expect(save).not.toHaveBeenCalled();
});

it("drops a waiting draft once the question has been checked", () => {
  const { rerender } = mount(watched());
  rerender({ state: watched({ phase: "feedback" }) });
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS));
  act(() => void window.dispatchEvent(new Event("blur")));
  expect(save).not.toHaveBeenCalled();
});

it("tells the screen when the session is open in another tab", async () => {
  save.mockRejectedValue(new ApiError("stale", 409, { code: "QUIZ_V2_STALE" }));
  const { dispatch } = mount(watched());
  await act(async () => {
    vi.advanceTimersByTime(DRAFT_SAVE_MS);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(dispatch).toHaveBeenCalledWith({ type: "session/stale" });
});

it("says nothing about a save that only failed", async () => {
  save.mockRejectedValue(new Error("offline"));
  const { dispatch } = mount(watched());
  await act(async () => {
    vi.advanceTimersByTime(DRAFT_SAVE_MS);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(dispatch).not.toHaveBeenCalled();
});

it("stops saving in a tab the session has left behind", () => {
  mount(watched({ stale: true }));
  act(() => void vi.advanceTimersByTime(DRAFT_SAVE_MS));
  expect(save).not.toHaveBeenCalled();
});
