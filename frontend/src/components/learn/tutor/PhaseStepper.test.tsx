// @vitest-environment jsdom
/**
 * The phase steps in the session's header (wf-session): Check-in · Plan ·
 * Learn · Wrap-up, from the loop's phase — passed steps say "done" to a screen
 * reader, the current one is marked `aria-current="step"`; an ordered list a
 * screen reader reads in order.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { LoopPhase } from "@/lib/api";
import { PhaseStepper, stepOf } from "./PhaseStepper";

afterEach(cleanup);

const LABELS = ["Check-in", "Plan", "Learn", "Wrap-up"];

function steps() {
  const list = screen.getByRole("list", { name: "Session progress" });
  expect(list.tagName).toBe("OL");
  return within(list).getAllByRole("listitem");
}

describe("PhaseStepper", () => {
  it.each<[LoopPhase, number]>([
    ["probe", 0],
    ["plan", 1],
    ["teach", 2],
    ["check", 2],
    ["feedback", 2],
    ["close", 3],
  ])("%s is step %i", (phase, at) => {
    expect(stepOf(phase)).toBe(at);
    render(<PhaseStepper phase={phase} />);
    const items = steps();
    expect(items.map((li) => li.querySelector("span:nth-child(2)")?.textContent)).toEqual(LABELS);
    items.forEach((li, i) => {
      const state = i < at ? "done" : i === at ? "current" : "todo";
      expect(li.dataset.state).toBe(state);
      expect(li.getAttribute("aria-current")).toBe(i === at ? "step" : null);
      // a dot and the name; a passed step says so
      expect(li.querySelector("[aria-hidden]")!.textContent).toBe("");
      expect(li.textContent?.trim()).toBe(state === "done" ? `${LABELS[i]} (done)` : LABELS[i]);
    });
  });

  it("marks exactly one step current", () => {
    render(<PhaseStepper phase="teach" />);
    const current = steps().filter((li) => li.getAttribute("aria-current") === "step");
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toBe("Learn");
  });

  it("says where Learn is in the plan, under it, while it is current", () => {
    render(<PhaseStepper phase="check" learnProgress="2 of 3" />);
    expect(screen.getByTestId("tutor-learn-progress").textContent).toBe("2 of 3");
    cleanup();
    render(<PhaseStepper phase="plan" learnProgress="2 of 3" />);
    expect(screen.queryByTestId("tutor-learn-progress")).toBeNull();
  });
});
