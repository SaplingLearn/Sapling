// @vitest-environment jsdom
/**
 * The overlay's own step options, driven on a fake clock (TourHost.test.tsx
 * walks whole tours in real time): a step that waits on something pending,
 * and what the overlay tells its host when a step is acted on.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TourOverlay, DISABLED_MS, type TourOverlayProps } from "./TourOverlay";
import { WAIT_MS, type TourStep } from "./tours";

/** jsdom lays nothing out: give every element a place on a 1280×800 screen. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ x: 200, y: 100, left: 200, top: 100, width: 120, height: 36, right: 320, bottom: 136, toJSON: () => ({}) }) as DOMRect,
  );
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
}

/** An upload dialog as the Library's: its Done is disabled while it reads. */
function Dialog({ state }: { state: "reading" | "done" | "failed" }) {
  return (
    <div data-testid="dialog" data-upload={state}>
      <button data-testid="done" disabled={state === "reading"}>{state === "reading" ? "Working…" : "Done"}</button>
    </div>
  );
}

const DONE: TourStep = {
  id: "done",
  target: '[data-testid="dialog"][data-upload="done"] [data-testid="done"]',
  pending: '[data-testid="dialog"]',
  title: "Your file is in",
  body: "Press Done.",
  kind: "act",
};

const calls = { onNext: vi.fn(), onJump: vi.fn(), onSkip: vi.fn(), onMissing: vi.fn() };
const overlay = (step: TourStep, more: Partial<TourOverlayProps> = {}) => (
  <TourOverlay step={step} index={0} total={1} ahead={[]} {...calls} {...more} />
);
/** Let the page settle for `ms`: the overlay looks again on every frame and tick. */
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"],
  });
  layOut();
  for (const fn of Object.values(calls)) fn.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a step that waits on something pending", () => {
  it("waits as long as it takes, past the page wait and a disabled control, then shows", () => {
    const { rerender } = render(<><Dialog state="reading" />{overlay(DONE)}</>);
    // Longer than an upload may take, and than any wait the engine has.
    pass(Math.max(WAIT_MS.long, DISABLED_MS) + 4 * 60 * 1000);
    expect(screen.queryByTestId("tour-card")).toBeNull();
    expect(calls.onMissing).not.toHaveBeenCalled();
    expect(calls.onSkip).not.toHaveBeenCalled();

    rerender(<><Dialog state="done" />{overlay(DONE)}</>);
    pass(1_000);
    expect(screen.getByTestId("tour-card").textContent).toContain("Your file is in");
    expect(screen.getByTestId("tour-beacon")).toBeTruthy();
  });

  it("never shows while what it waits on ends another way, and is passed over once that has gone", () => {
    const { rerender } = render(<><Dialog state="reading" />{overlay(DONE)}</>);
    pass(2_000);
    // Every file failed: the dialog stays, with nothing to point at.
    rerender(<><Dialog state="failed" />{overlay(DONE)}</>);
    pass(WAIT_MS.long + 1_000);
    expect(screen.queryByTestId("tour-card")).toBeNull();
    expect(calls.onMissing).not.toHaveBeenCalled();

    // Closed: nothing left to wait for.
    rerender(overlay(DONE));
    pass(1_000);
    expect(calls.onMissing).toHaveBeenCalledTimes(1);
    expect(calls.onSkip).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tour-card")).toBeNull();
  });

  it("is passed over at once when nothing is pending to begin with", () => {
    render(overlay(DONE));
    pass(500);
    expect(calls.onMissing).toHaveBeenCalledTimes(1);
  });

  it("a step with nothing pending still gives up after its wait", () => {
    const plain: TourStep = { ...DONE, pending: undefined };
    render(<><Dialog state="failed" />{overlay(plain)}</>);
    pass(WAIT_MS.page - 1_000);
    expect(calls.onMissing).not.toHaveBeenCalled();
    pass(2_000);
    expect(calls.onMissing).toHaveBeenCalledTimes(1);
  });
});

describe("moving on", () => {
  it("says the student acted when they use an act step's control", () => {
    render(<><Dialog state="done" />{overlay(DONE)}</>);
    pass(1_000);
    fireEvent.click(screen.getByTestId("done"));
    pass(10);
    expect(calls.onNext).toHaveBeenCalledTimes(1);
    expect(calls.onNext).toHaveBeenCalledWith(true);
  });

  it("doesn't say so for Next on a step that explains", () => {
    const explain: TourStep = { ...DONE, kind: "explain", pending: undefined };
    render(<><Dialog state="done" />{overlay(explain, { total: 2 })}</>);
    pass(1_000);
    fireEvent.click(screen.getByTestId("tour-next"));
    expect(calls.onNext).toHaveBeenCalledTimes(1);
    expect(calls.onNext.mock.calls[0]).toEqual([]);
  });
});
