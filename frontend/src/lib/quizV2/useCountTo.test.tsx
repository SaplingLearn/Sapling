// @vitest-environment jsdom
/**
 * The counting number (handoff §6.3).
 *
 * The rule is small and exact — a sixth of the way every 30ms, at least
 * one, down as well as up — and it is the kind of thing that is "about
 * right" by eye and wrong at the edges: overshooting the target, never
 * arriving at it, or running up from zero when the page first draws.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => reduced.value,
}));

import { COUNT_TICK_MS, countStep, useCountTo } from "./useCountTo";

function Shown({ value }: { value: number }) {
  return <output data-testid="n">{useCountTo(value)}</output>;
}

beforeEach(() => {
  vi.useFakeTimers();
  reduced.value = false;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("one step", () => {
  it("moves a sixth of what is left", () => {
    expect(countStep(0, 60)).toBe(10);
    expect(countStep(60, 0)).toBe(50);
  });

  it("moves at least one, so a small change still ticks", () => {
    expect(countStep(100, 103)).toBe(101);
    expect(countStep(100, 97)).toBe(99);
  });

  it("lands on the target instead of passing it", () => {
    expect(countStep(99, 100)).toBe(100);
    expect(countStep(100, 100)).toBe(100);
  });
});

describe("the shown number", () => {
  it("starts at its value, not at zero", () => {
    render(<Shown value={1240} />);
    expect(screen.getByTestId("n")).toHaveTextContent("1240");
  });

  it("counts up to a new value and stops on it", () => {
    const { rerender } = render(<Shown value={100} />);
    rerender(<Shown value={160} />);
    act(() => void vi.advanceTimersByTime(COUNT_TICK_MS));
    expect(screen.getByTestId("n")).toHaveTextContent("110");
    act(() => void vi.advanceTimersByTime(COUNT_TICK_MS * 60));
    expect(screen.getByTestId("n")).toHaveTextContent("160");
  });

  it("counts down as readily as up", () => {
    const { rerender } = render(<Shown value={100} />);
    rerender(<Shown value={94} />);
    act(() => void vi.advanceTimersByTime(COUNT_TICK_MS));
    expect(screen.getByTestId("n")).toHaveTextContent("99");
    act(() => void vi.advanceTimersByTime(COUNT_TICK_MS * 10));
    expect(screen.getByTestId("n")).toHaveTextContent("94");
  });

  it("jumps under reduced motion", () => {
    reduced.value = true;
    const { rerender } = render(<Shown value={100} />);
    rerender(<Shown value={160} />);
    expect(screen.getByTestId("n")).toHaveTextContent("160");
  });
});
