// @vitest-environment jsdom
/** The step-through: the running line, the stack's frames, the caption, and
 *  the ways to move (buttons, the step rail, the keyboard). */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TraceView, TRACE_COPY } from "./TraceView";
import { LESSON_COPY } from "./lessonCopy";
import type { Artifact } from "./model";

type Trace = Extract<Artifact, { kind: "trace" }>;

const FACT: Trace = {
  kind: "trace", id: "tr", title: "Step through fact(2)", topic: "Recursion",
  code: "int fact(int n) {\n  if (n == 0)\n    return 1;\n  return n * fact(n - 1);\n}",
  tags: { "1": "base case", "3": "recursive step" },
  steps: [
    { line: 0, frames: [{ call: "fact(1)", state: "running" }], caption: "fact(1) starts." },
    { line: 3, frames: [{ call: "fact(1)", state: "waiting" }, { call: "fact(0)", state: "running" }], caption: "fact(1) calls fact(0)." },
    { line: 2, frames: [{ call: "fact(1)", state: "waiting" }, { call: "fact(0)", state: "returned", value: "1" }], caption: "fact(0) returns 1." },
    { line: 3, frames: [{ call: "fact(1)", state: "returned", value: "1" }], caption: "fact(1) returns 1 * 1." },
  ],
};

afterEach(cleanup);

const lit = () => document.querySelector('[data-lit="true"]');
const frames = () => within(screen.getByRole("list", { name: TRACE_COPY.stackList })).queryAllByRole("listitem");
const step = () => fireEvent.click(screen.getByTestId("artifact-trace-step"));

describe("TraceView", () => {
  it("starts before the first call: nothing lit, an empty stack, Back unavailable", () => {
    render(<TraceView a={FACT} />);
    expect(screen.getByText(LESSON_COPY.notStarted)).toBeTruthy();
    expect(screen.getByText(LESSON_COPY.empty)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(TRACE_COPY.intro);
    expect(lit()).toBeNull();
    expect(frames()).toHaveLength(0);
    expect(screen.getByTestId("artifact-trace-back").getAttribute("aria-disabled")).toBe("true");
  });

  it("numbers every line and shows its tags", () => {
    render(<TraceView a={FACT} />);
    const code = screen.getByRole("region", { name: TRACE_COPY.codeScroll });
    expect(code.textContent).toContain("1int fact(int n) {");
    expect(code.textContent).toContain("5}");
    expect(screen.getByTestId("code-tag-1").textContent).toBe("base case");
    expect(screen.getByTestId("code-tag-3").textContent).toBe("recursive step");
  });

  it("Step lights the running line, stacks the frames newest on top and says what happened", () => {
    render(<TraceView a={FACT} />);
    step(); step();
    expect(lit()?.textContent).toContain("return n * fact(n - 1);");
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("fact(1) calls fact(0).");
    expect(screen.getByText(TRACE_COPY.where(2, 3))).toBeTruthy();
    const [top, bottom] = frames();
    expect(top.dataset.state).toBe("running");
    expect(top.textContent).toContain("fact(0)");
    expect(bottom.dataset.state).toBe("waiting");
    expect(bottom.textContent).toContain("waiting on fact(0)");
    expect(screen.getByText(TRACE_COPY.depth(2, 2))).toBeTruthy();
  });

  it("a returned frame shows its value and joins 'Returned so far'", () => {
    render(<TraceView a={FACT} />);
    step(); step(); step();
    expect(frames()[0].dataset.state).toBe("returned");
    expect(frames()[0].textContent).toContain("returns 1");
    expect(screen.getByText("fact(0) = 1")).toBeTruthy();
  });

  it("stops at the last step; Back and Start over go back", () => {
    render(<TraceView a={FACT} />);
    for (let i = 0; i < 6; i++) step();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    expect(screen.getByTestId("artifact-trace-step").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByTestId("artifact-trace-back"));
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
    fireEvent.click(screen.getByTestId("artifact-trace-restart"));
    expect(screen.getByText(LESSON_COPY.notStarted)).toBeTruthy();
  });

  it("the step rail jumps to any step and marks the current one", () => {
    render(<TraceView a={FACT} />);
    const rail = screen.getByRole("navigation", { name: TRACE_COPY.progress });
    fireEvent.click(within(rail).getByRole("button", { name: TRACE_COPY.goTo(3) }));
    expect(screen.getByRole("status").textContent).toBe("fact(0) returns 1.");
    expect(within(rail).getByRole("button", { name: TRACE_COPY.goTo(3) }).getAttribute("aria-current")).toBe("step");
  });

  it("arrow keys step from a focused control; Home and End jump; modified keys are left alone", () => {
    render(<TraceView a={FACT} />);
    const btn = screen.getByTestId("artifact-trace-step");
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    fireEvent.keyDown(btn, { key: "ArrowDown" });
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    fireEvent.keyDown(btn, { key: "ArrowLeft" });
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    fireEvent.keyDown(btn, { key: "End" });
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    fireEvent.keyDown(btn, { key: "ArrowLeft", altKey: true });
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    fireEvent.keyDown(btn, { key: "Home" });
    expect(screen.getByText(LESSON_COPY.notStarted)).toBeTruthy();
  });

  it("left / right inside the code box scroll it instead of stepping", () => {
    render(<TraceView a={FACT} />);
    const code = screen.getByRole("region", { name: TRACE_COPY.codeScroll });
    expect(code.tabIndex).toBe(0);
    fireEvent.keyDown(code, { key: "ArrowRight" });
    expect(screen.getByText(LESSON_COPY.notStarted)).toBeTruthy();
    fireEvent.keyDown(code, { key: "ArrowDown" });
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
  });
});

describe("the code box", () => {
  it("never wraps a line: the code keeps its indentation, scrolls sideways, and its numbers stay pinned", () => {
    render(<TraceView a={FACT} />);
    const box = document.querySelector("[data-trace-scroll]") as HTMLElement;
    expect(box.className).toContain("overflow-x-auto");
    const rows = [...box.querySelectorAll('[data-testid="trace-line-number"]')].map((n) => n.parentElement as HTMLElement);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.className).not.toContain("flex-wrap");
      expect(row.className).toContain("whitespace-pre");
    }
    const number = rows[1].querySelector('[data-testid="trace-line-number"]') as HTMLElement;
    expect(number.className).toContain("sticky");
    expect(number.className).toContain("left-0");
    // the second line's indentation is in the text, as written
    expect(rows[1].textContent).toMatch(/^2 {2}if \(n == 0\)/);
    // the tag sits after the code on its line
    const tag = within(rows[1]).getByTestId("code-tag-1");
    expect(rows[1].lastElementChild).toBe(tag);
  });

  it("heads the step-through with its kind and the concept, the title left to the pane's head", () => {
    render(<TraceView a={{ ...FACT, topic: "converting -6 to 8-bit two's complement, step by step" }} />);
    const group = screen.getByRole("group", { name: `Step-through: ${FACT.title}` });
    expect(group.textContent).not.toContain(FACT.title);
    expect(within(group).getByTestId("artifact-concept").getAttribute("title")).toBe("converting -6 to 8-bit two's complement, step by step");
  });
});
