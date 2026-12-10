// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { QUIZ_DURATION_MS } from "./motion";
import { useSlideOut } from "./useSlideOut";

/** A browser that answers the reduced-motion question. */
function motion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({ matches: reduced && query.includes("reduce"), media: query }),
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useSlideOut (handoff §5.1: the question leaves, then the next arrives)", () => {
  it("holds the advance for the length of the exit, and says so meanwhile", () => {
    motion(false);
    const advance = vi.fn();
    const { result } = renderHook(() => useSlideOut(advance, "qi_1"));
    expect(result.current.leaving).toBe(false);

    act(() => result.current.next());
    expect(result.current.leaving).toBe(true);
    expect(advance).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(QUIZ_DURATION_MS["slide-out"] - 1));
    expect(advance).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("ignores a second Continue while the first is still leaving", () => {
    // Enter held down, or a double click: one question, one advance.
    motion(false);
    const advance = vi.fn();
    const { result } = renderHook(() => useSlideOut(advance, "qi_1"));
    act(() => result.current.next());
    act(() => result.current.next());
    act(() => vi.advanceTimersByTime(QUIZ_DURATION_MS["slide-out"]));
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("is not leaving once the question has changed", () => {
    motion(false);
    const { result, rerender } = renderHook(({ id }) => useSlideOut(() => undefined, id), {
      initialProps: { id: "qi_1" },
    });
    act(() => result.current.next());
    rerender({ id: "qi_2" });
    // The next question must never inherit an exit it did not start.
    expect(result.current.leaving).toBe(false);
  });

  it("brings the question back if the advance went nowhere", () => {
    // A failed advance must not leave the student looking at a faded-out
    // question with no way to act on it.
    motion(false);
    const { result } = renderHook(() => useSlideOut(() => undefined, "qi_1"));
    act(() => result.current.next());
    act(() => vi.advanceTimersByTime(QUIZ_DURATION_MS["slide-out"]));
    expect(result.current.leaving).toBe(false);
  });

  it("advances at once under reduced motion", () => {
    // 190ms a question for an animation they will not see is a tax.
    motion(true);
    const advance = vi.fn();
    const { result } = renderHook(() => useSlideOut(advance, "qi_1"));
    act(() => result.current.next());
    expect(advance).toHaveBeenCalledTimes(1);
    expect(result.current.leaving).toBe(false);
  });

  it("advances at once where the browser cannot say whether motion plays", () => {
    vi.stubGlobal("matchMedia", undefined);
    const advance = vi.fn();
    const { result } = renderHook(() => useSlideOut(advance, "qi_1"));
    act(() => result.current.next());
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("does not advance after the session has gone", () => {
    motion(false);
    const advance = vi.fn();
    const { result, unmount } = renderHook(() => useSlideOut(advance, "qi_1"));
    act(() => result.current.next());
    unmount();
    act(() => vi.advanceTimersByTime(QUIZ_DURATION_MS["slide-out"]));
    expect(advance).not.toHaveBeenCalled();
  });
});
