// @vitest-environment jsdom
/**
 * The worked example: the problem with its code set apart, steps revealed one
 * at a time (with a nudge to try the next first), Show all, Start over, the
 * result once every step is out (and focus handed to it), and the math set as
 * math while code-like lines stay as written.
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EXAMPLE_COPY, ExampleView, isMath, layoutCode, splitProblem } from "./ExampleView";
import { LESSON_COPY } from "./lessonCopy";
import type { Artifact } from "./model";

afterEach(cleanup);

const NESTED: Extract<Artifact, { kind: "example" }> = {
  kind: "example", id: "ex", title: "Big-O of a nested loop", topic: "Big-O Analysis",
  problem: "How many times does the inner statement run? for (i = 0; i < n; i++) for (j = i; j < n; j++) count++;",
  result: "The body runs n(n+1)/2 times, which is O(n^2).",
  steps: [
    { title: "Count the inner loop for one i", math: "n - i", why: "j starts at i and stops before n." },
    { title: "Add up every pass", math: "n + (n-1) + ... + 1", why: "i goes from 0 to n - 1." },
    { title: "Use the arithmetic series", math: "n(n+1)/2", why: "The sum of 1 to n is n(n+1)/2." },
    { title: "Keep the dominant term", math: "O(n^2)", why: "Drop the constant and the lower-order term." },
  ],
};

describe("the worked example's text", () => {
  it("splits a one-line problem into its question and its code, one loop header per line", () => {
    const { prose, code } = splitProblem(NESTED.problem);
    expect(prose).toBe("How many times does the inner statement run?");
    expect(code).toBe("for (i = 0; i < n; i++)\n  for (j = i; j < n; j++)\n    count++;");
  });

  it("leaves a problem with no code, and code with braces or lines, as written", () => {
    expect(splitProblem("Write sum(n), which returns 1 + 2 + … + n.")).toEqual({ prose: "Write sum(n), which returns 1 + 2 + … + n.", code: null });
    expect(splitProblem("Trace it:\ndef f(n):\n  return 0").code).toBe("def f(n):\n  return 0");
    expect(layoutCode("while (x) { x--; }")).toBe("while (x) { x--; }");
  });

  it("sets math as math and code as code", () => {
    for (const m of ["n - i", "n(n+1)/2", "O(n^2)", "n + (n-1) + ... + 1", "O(log n)"]) expect(isMath(m)).toBe(true);
    for (const c of ["sum([]) = 0", "2 + sum([3])", "x == 0", "return n"]) expect(isMath(c)).toBe(false);
  });
});

describe("ExampleView", () => {
  it("shows the problem, its code in a named, focusable region, and the first step", () => {
    render(<ExampleView a={NESTED} />);
    expect(screen.getByRole("heading", { name: EXAMPLE_COPY.problem })).toBeTruthy();
    const code = screen.getByRole("region", { name: EXAMPLE_COPY.code });
    expect(code.getAttribute("tabindex")).toBe("0");
    expect(code.textContent).toContain("count++;");
    expect(screen.getByText("1 of 4 steps")).toBeTruthy();
    expect(screen.getByTestId("artifact-example-step-0")).toBeTruthy();
    expect(screen.queryByTestId("artifact-example-step-1")).toBeNull();
    expect(screen.getByTestId("artifact-example-upcoming").textContent).toContain(EXAMPLE_COPY.upcoming(2, 4));
    // Nothing to start over from yet.
    expect(screen.queryByRole("button", { name: LESSON_COPY.restart })).toBeNull();
  });

  it("reads the math in its plain form and shows it typeset", () => {
    render(<ExampleView a={NESTED} />);
    const step = screen.getByTestId("artifact-example-step-0");
    expect(step.querySelector("i")?.textContent).toBe("n");
    expect(screen.getByText("n - i").className).toContain("sr-only");
  });

  it("reveals one step at a time, then the result, and hands focus to it", () => {
    render(<ExampleView a={NESTED} />);
    const next = () => fireEvent.click(screen.getByRole("button", { name: LESSON_COPY.next }));
    next();
    expect(screen.getByText("2 of 4 steps")).toBeTruthy();
    expect(screen.getByTestId("artifact-example-step-1")).toBeTruthy();
    expect(screen.queryByTestId("artifact-example-result")).toBeNull();
    next();
    next();
    expect(screen.queryByRole("button", { name: LESSON_COPY.next })).toBeNull();
    expect(screen.queryByTestId("artifact-example-upcoming")).toBeNull();
    const result = screen.getByTestId("artifact-example-result");
    expect(result.textContent).toBe("The body runs n(n+1)/2 times, which is O(n2).");
    expect(result.querySelector("sup")?.textContent).toBe("2");
    expect(document.activeElement).toBe(screen.getByRole("status"));
  });

  it("shows every step at once, and starts over from the first", () => {
    render(<ExampleView a={NESTED} />);
    fireEvent.click(screen.getByRole("button", { name: EXAMPLE_COPY.showAll }));
    expect(screen.getByText("4 of 4 steps")).toBeTruthy();
    expect(screen.getByTestId("artifact-example-result")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: LESSON_COPY.restart }));
    expect(screen.getByText("1 of 4 steps")).toBeTruthy();
    expect(screen.queryByTestId("artifact-example-result")).toBeNull();
    expect(screen.getByRole("button", { name: LESSON_COPY.next })).toBeTruthy();
  });

  it("with no result, hands focus to Start over when the last step is out", () => {
    render(<ExampleView a={{ ...NESTED, result: null, steps: NESTED.steps.slice(0, 2) }} />);
    // One step left: no Show all.
    expect(screen.queryByRole("button", { name: EXAMPLE_COPY.showAll })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: LESSON_COPY.next }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: LESSON_COPY.restart }));
  });
});
