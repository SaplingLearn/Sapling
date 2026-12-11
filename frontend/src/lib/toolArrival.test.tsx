// @vitest-environment jsdom
/**
 * The Study hub's hand-off as one arrival: the first surface the tool paints
 * plays `tool-enter`, a surface taking over mid-way continues it, a later one
 * takes nothing, and content settling into it fades lightly. Without a mark
 * every surface keeps its own class.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import {
  TOOL_ENTER_MS,
  arrivalElapsed,
  handoffTarget,
  markToolHandoff,
  resetToolHandoff,
  toolArriving,
  useToolArrival,
  useToolSettle,
} from "./toolArrival";

afterEach(() => {
  resetToolHandoff();
  vi.useRealTimers();
});

describe("toolArrival", () => {
  it("without a hand-off, every surface keeps its own class", () => {
    expect(renderHook(() => useToolArrival("fade-in")).result.current).toEqual({ className: "fade-in" });
    expect(renderHook(() => useToolArrival()).result.current).toEqual({ className: "" });
    expect(renderHook(() => useToolSettle("tool-enter")).result.current).toBe("tool-enter");
    expect(handoffTarget()).toBeNull();
  });

  it("the first surface after the mark arrives; one taking over continues it from where it got to", () => {
    vi.useFakeTimers({ now: 1_000 });
    markToolHandoff("/flashcards?course=c1&start=1");
    expect(renderHook(() => useToolArrival("tool-enter")).result.current).toEqual({ className: "tool-enter" });
    vi.setSystemTime(1_120);
    const takeover = renderHook(() => useToolArrival("tool-enter")).result.current;
    expect(takeover.className).toMatch(/^tool-enter \[animation-delay:var\(--tool-arrival-delay/);
    // The delay is how far the arrival had got when the host went on screen.
    expect(document.documentElement.style.getPropertyValue("--tool-arrival-delay")).toBe("-120ms");
    // Inside a host still arriving, content adds nothing.
    expect(renderHook(() => useToolSettle("tool-enter")).result.current).toBe("");
  });

  it("a host rendered early but put on screen later continues from the later point", () => {
    vi.useFakeTimers({ now: 1_000 });
    markToolHandoff("/flashcards?course=c1&start=1");
    renderHook(() => useToolArrival());
    // The page renders 40ms in (its data still on its way) but goes on screen 300ms in.
    const now = vi.spyOn(Date, "now").mockReturnValueOnce(1_040).mockReturnValue(1_300);
    renderHook(() => useToolArrival("tool-enter"));
    expect(document.documentElement.style.getPropertyValue("--tool-arrival-delay")).toBe("-300ms");
    now.mockRestore();
  });

  it("once the arrival has played, a new surface takes nothing and content fades lightly", () => {
    vi.useFakeTimers({ now: 1_000 });
    window.history.pushState(null, "", "/study/guide/g1");
    markToolHandoff("/study/guide/g1");
    renderHook(() => useToolArrival());
    vi.setSystemTime(1_000 + TOOL_ENTER_MS + 10);
    expect(renderHook(() => useToolArrival("tool-enter")).result.current).toEqual({ className: "" });
    expect(renderHook(() => useToolSettle("tool-enter")).result.current).toBe("fade-in");
  });

  it("a page the hand-off did not go to keeps its own entrance, and lets the hand-off go", () => {
    vi.useFakeTimers({ now: 1_000 });
    window.history.pushState(null, "", "/quiz/session/s1");
    markToolHandoff("/quiz/session/s1");
    renderHook(() => useToolArrival());
    vi.setSystemTime(1_000 + TOOL_ENTER_MS + 5_000);
    window.history.pushState(null, "", "/flashcards");
    expect(renderHook(() => useToolArrival("tool-enter")).result.current).toEqual({ className: "tool-enter" });
    expect(handoffTarget()).toBeNull();
  });

  it("tells content whether the arrival is playing, so it can let the arrival carry it", () => {
    vi.useFakeTimers({ now: 1_000 });
    expect(toolArriving()).toBe(false);
    markToolHandoff("/quiz/session/s1");
    expect(toolArriving()).toBe(false); // nothing has arrived yet
    renderHook(() => useToolArrival());
    vi.setSystemTime(1_200);
    expect(toolArriving()).toBe(true);
    vi.setSystemTime(1_000 + TOOL_ENTER_MS);
    expect(toolArriving()).toBe(false);
  });

  it("says where the hand-off is going, for a skeleton that must match it", () => {
    markToolHandoff("/flashcards?course=c1&start=1");
    const target = handoffTarget();
    expect(target?.pathname).toBe("/flashcards");
    expect(target?.searchParams.get("start")).toBe("1");
  });

  it("a mark nobody arrives on is let go, and a new mark starts afresh", () => {
    vi.useFakeTimers({ now: 0 });
    markToolHandoff("/quiz/session/s1");
    vi.setSystemTime(60_000);
    expect(arrivalElapsed()).toBeNull();
    expect(renderHook(() => useToolArrival("fade-in")).result.current).toEqual({ className: "fade-in" });
    markToolHandoff("/learn");
    expect(arrivalElapsed()).toBe(0);
  });
});
