// @vitest-environment jsdom
/**
 * The session clock, running (spec §9.5).
 *
 * `stopwatch.ts` already tests the arithmetic. These are about the part
 * that was missing entirely: nothing ticked it, so the display never moved
 * and no heartbeat ever reached the server — a quiz that recorded no time
 * at all while showing a clock.
 *
 * Two rules carry most of it: hiding is not pausing (hidden still counts),
 * and the per-item times are their own measurement rather than something
 * derived from the total.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HEARTBEAT_MS } from "./stopwatch";
import { TICK_MS, useQuizV2Stopwatch, type Beat } from "./useStopwatch";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Options = Parameters<typeof useQuizV2Stopwatch>[0];

const run = (over: Partial<Options> = {}) => {
  const beats: Beat[] = [];
  const ticks: number[] = [];
  const initialProps: Options = {
    on: true,
    running: true,
    itemId: "qi_1",
    onTick: (ms: number) => ticks.push(ms),
    onBeat: (b: Beat) => beats.push(b),
    ...over,
  };
  const view = renderHook((props: Options) => useQuizV2Stopwatch(props), {
    initialProps,
  });
  /** Re-render with one thing changed, keeping the callbacks attached. */
  const change = (patch: Partial<Options>) =>
    act(() => view.rerender({ ...initialProps, ...patch }));
  return { view, beats, ticks, change };
};

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("it actually moves", () => {
  it("ticks the session's total once a second", () => {
    const { ticks } = run();
    advance(TICK_MS * 3);
    expect(ticks.length).toBe(3);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(TICK_MS * 3);
  });

  it("does not run before a question is on screen", () => {
    // The preview, the loading screen and the summary are not time the
    // student spent answering.
    const { ticks, view } = run({ running: false });
    advance(TICK_MS * 3);
    expect(view.result.current.elapsedMs).toBe(0);
    expect(ticks.every((t) => t === 0)).toBe(true);
  });

  it("does nothing at all when the session is untimed", () => {
    const { ticks, beats } = run({ on: false });
    advance(HEARTBEAT_MS * 2);
    expect(ticks).toEqual([]);
    expect(beats).toEqual([]);
  });

  it("resumes from the time already banked", () => {
    // A student walking back into a half-done quiz should not see its
    // clock restart at zero.
    const { view } = run({ bankedMs: 90_000 });
    expect(view.result.current.elapsedMs).toBeGreaterThanOrEqual(90_000);
  });
});

describe("hiding is not pausing", () => {
  it("keeps counting while hidden", () => {
    const { view } = run();
    act(() => view.result.current.toggleHidden());
    advance(TICK_MS * 3);
    expect(view.result.current.hidden).toBe(true);
    expect(view.result.current.elapsedMs).toBeGreaterThanOrEqual(TICK_MS * 3);
  });

  it("stops counting while paused", () => {
    const { view } = run();
    advance(TICK_MS * 2);
    const atPause = view.result.current.elapsedMs;
    act(() => view.result.current.togglePaused());
    advance(TICK_MS * 5);
    expect(view.result.current.elapsedMs).toBe(atPause);
  });

  it("picks back up where it stopped", () => {
    const { view } = run();
    advance(TICK_MS * 2);
    act(() => view.result.current.togglePaused());
    advance(TICK_MS * 5);
    const banked = view.result.current.elapsedMs;
    act(() => view.result.current.togglePaused());
    advance(TICK_MS * 2);
    expect(view.result.current.elapsedMs).toBeGreaterThan(banked);
    // The paused stretch is not credited back.
    expect(view.result.current.elapsedMs).toBeLessThan(banked + TICK_MS * 4);
  });
});

describe("the per-item clock is its own measurement", () => {
  it("restarts on a new question", () => {
    const { view, change } = run();
    advance(TICK_MS * 3);
    expect(view.result.current.itemMs).toBeGreaterThanOrEqual(TICK_MS * 3);
    change({ itemId: "qi_2" });
    expect(view.result.current.itemMs).toBeLessThan(TICK_MS);
  });

  it("keeps the session's total across the change", () => {
    // The summary's time chart needs both: which question cost four
    // minutes, and how long the whole thing took.
    const { view, change } = run();
    advance(TICK_MS * 3);
    change({ itemId: "qi_2" });
    expect(view.result.current.elapsedMs).toBeGreaterThanOrEqual(TICK_MS * 3);
  });
});

describe("the heartbeat (§9.5)", () => {
  it("sends every fifteen seconds, not every tick", () => {
    const { beats } = run();
    advance(HEARTBEAT_MS + TICK_MS);
    expect(beats.length).toBe(1);
    advance(HEARTBEAT_MS);
    expect(beats.length).toBe(2);
  });

  it("carries the per-item times, keyed by item", () => {
    const { beats } = run();
    advance(HEARTBEAT_MS + TICK_MS);
    expect(Object.keys(beats[0].perItem)).toEqual(["qi_1"]);
    expect(beats[0].perItem.qi_1).toBeGreaterThan(0);
  });

  it("sends when the window loses focus", () => {
    // A student who switched tabs is not answering. The last thing the
    // server heard should be true even if the tab never comes back.
    const { beats } = run();
    advance(TICK_MS * 2);
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(beats.length).toBeGreaterThanOrEqual(1);
    expect(beats.at(-1)?.paused).toBe(true);
  });
});
