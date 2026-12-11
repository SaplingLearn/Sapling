// @vitest-environment jsdom
/**
 * The worked example: the problem with its code set apart, steps revealed one
 * at a time (with a nudge to try the next first), Show all, Start over, the
 * result once every step is out (and focus handed to it), and the math set as
 * math while code-like lines stay as written.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The pane loads the chat's renderer lazily; here it gets the real one, already loaded (as Prose.test does).
vi.mock("next/dynamic", async () => {
  const { MarkdownChat } = await import("@/components/chat/MarkdownChat");
  return { default: () => MarkdownChat };
});
vi.mock("@/components/chat/MermaidBlock", () => ({ MermaidBlock: () => null }));
vi.mock("@/components/chat/FunctionPlot", () => ({ FunctionPlot: () => null }));

import { EXAMPLE_COPY, ExampleView, isMath, layoutCode, splitProblem, workingKind } from "./ExampleView";
import { isTex, texSymbols, texToText, wordsAsText } from "./tex";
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

describe("LaTeX in a step's working", () => {
  const BINARY: Extract<Artifact, { kind: "example" }> = {
    ...NESTED, id: "bin", title: "Writing -5 in 8-bit two's complement", topic: "converting -5 to two's complement, step by step",
    problem: "Write -5 in 8-bit two's complement.", result: "-5 is 11111011.",
    steps: [
      { title: "Write +5", math: "5_{10} = 00000101_2", why: "Start from the magnitude." },
      { title: "Invert", math: "00000101 \\rightarrow 11111010", why: "Flip every bit." },
      { title: "Check", math: "11111011_2 = 251_{10}, \\quad 251 - 256 = -5", why: "The top bit weighs -128." },
      { title: "Mask", math: "x \\,\\&\\, 1", why: "Keep the low bit." },
    ],
  };

  it("typesets it with the app's KaTeX, never showing the commands", async () => {
    render(<ExampleView a={BINARY} />);
    fireEvent.click(screen.getByTestId("artifact-example-all"));
    const maths = screen.getAllByTestId("artifact-example-math");
    expect(maths.map((m) => m.dataset.kind)).toEqual(["tex", "tex", "tex", "tex"]);
    await waitFor(() => expect(maths[1].querySelector(".katex")).not.toBeNull());
    for (const m of maths) {
      await waitFor(() => expect(m.querySelector(".katex")).not.toBeNull());
      // what a reader sees is KaTeX's HTML; its MathML annotation keeps the source
      const shown = m.querySelector(".katex-html")?.textContent ?? "";
      expect(shown).not.toMatch(/\\[a-z]|_\{|\\,/);
    }
  });

  it("heads the example with its kind and the concept, the title left to the pane's head", () => {
    render(<ExampleView a={BINARY} />);
    const group = screen.getByRole("group", { name: `Worked example: ${BINARY.title}` });
    expect(group.textContent).not.toContain(BINARY.title);
    expect(screen.getByTestId("artifact-concept").getAttribute("title")).toBe(BINARY.topic);
  });

  it("keeps code as code and plain math as math", () => {
    expect(workingKind("n(n+1)/2")).toBe("math");
    expect(workingKind("count += 1;")).toBe("code");
    expect(workingKind("arr[i] = arr[j]")).toBe("code");
    expect(workingKind("my_var = other_var")).toBe("code");
    expect(workingKind("printf(\"\\n\");")).toBe("code");
    expect(workingKind("5_{10} = 00000101_2")).toBe("tex");
    expect(workingKind("a \\oplus b")).toBe("tex");
  });
});

describe("LaTeX read as plain text", () => {
  it("says the commands as symbols, drops subscripts and braces", () => {
    expect(texToText("5_{10} = 00000101_2")).toBe("5 = 00000101");
    expect(texToText("00000101 \\rightarrow 11111010")).toBe("00000101 → 11111010");
    expect(texToText("11111011_2 = 251_{10}, \\quad 251 - 256 = -5")).toBe("11111011 = 251, 251 - 256 = -5");
    expect(texToText("x \\,\\&\\, 1")).toBe("x & 1");
    expect(texToText("a \\oplus b \\mid c")).toBe("a ⊕ b | c");
    expect(texToText("2^{n-1} \\le \\text{max}")).toBe("2^(n-1) ≤ max");
    expect(texToText("\\frac{1}{2}")).toBe("(1)/(2)");
  });

  it("knows LaTeX from code", () => {
    expect(isTex("5_{10} = 00000101_2")).toBe(true);
    expect(isTex("x \\,\\&\\, y")).toBe(true);
    expect(isTex("n(n+1)/2")).toBe(false);
    expect(isTex("return x_1;")).toBe(false);
    expect(isTex("s = \"a\\nb\"")).toBe(false);
  });

  it("turns a stray command in prose into its symbol", () => {
    expect(texSymbols("then \\rightarrow add one")).toBe("then → add one");
    expect(texSymbols("plain words")).toBe("plain words");
  });
});

describe("words inside the math", () => {
  it("are set as text, not as a product of italic letters", () => {
    expect(wordsAsText("11011011_2 = 219 unsigned, and 256 - 219 = 37")).toBe("11011011_2 = 219 \\text{ unsigned, and } 256 - 219 = 37");
    expect(wordsAsText("a \\oplus b \\le c_{max}")).toBe("a \\oplus b \\le c_{max}");
    expect(wordsAsText("\\text{carry} = 1")).toBe("\\text{carry} = 1");
  });
});
