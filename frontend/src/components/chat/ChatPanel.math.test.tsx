// @vitest-environment jsdom
/**
 * A tutor turn with math, as the Learn page draws it: ChatPanel's
 * `AssistantBody` lifts the "Key idea: …" paragraph into its own block and
 * hands each part to MarkdownChat, so the math has to render in the key idea
 * and in the body, in both markdown profiles ("inert" is the Learn page's).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// The real renderer (ChatPanel loads it lazily through next/dynamic).
vi.mock("next/dynamic", async () => {
  const { MarkdownChat } = await import("./MarkdownChat");
  return { default: () => MarkdownChat };
});

import { ChatPanel, type ChatMsg } from "./ChatPanel";

afterEach(cleanup);

const R = String.raw;

const TURN = [
  R`Key idea: A $2 \times 2$ matrix $\begin{bmatrix} a & b \\ c & d \end{bmatrix}$ has determinant $ad - bc$.`,
  "For this one:",
  "$$\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}\n$$",
  R`the determinant is \(1 \cdot 4 - 2 \cdot 3 = -2\), and half of it is $\frac{-2}{2} = -1$.`,
  "What is the determinant of\n\n\\[\n\\begin{bmatrix} 2 & 0 \\\\ 0 & 5 \\end{bmatrix}\n\\]",
].join("\n\n");

const tex = (root: Element) =>
  [...root.querySelectorAll('annotation[encoding="application/x-tex"]')].map((a) => a.textContent);

describe.each(["rich", "inert"] as const)("a tutor turn with math in ChatPanel (markdown=%s)", (markdown) => {
  it("renders the math of the key idea in its block and the math of the body under it", () => {
    const rows: ChatMsg[] = [{ id: "a", role: "assistant", content: TURN }];
    render(<ChatPanel messages={rows} onSend={() => {}} markdown={markdown} />);
    const turn = screen.getByTestId("tutor-turn");
    expect(turn.querySelector(".katex-error")).toBeNull();

    const idea = screen.getByTestId("tutor-key-idea");
    expect(tex(idea)).toEqual([R`2 \times 2`, R`\begin{bmatrix} a & b \\ c & d \end{bmatrix}`, "ad - bc"]);
    expect(idea.querySelector(".katex-display")).toBeNull();
    expect(idea.textContent).toMatch(/^Key idea: A /);

    expect(tex(turn)).toHaveLength(7);
    const displays = [...turn.querySelectorAll(".katex-display")];
    expect(displays.map((d) => tex(d)[0])).toEqual([
      R`\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}`,
      R`\begin{bmatrix} 2 & 0 \\ 0 & 5 \end{bmatrix}`,
    ]);
    expect(turn.textContent).not.toContain("$");
    expect(turn.textContent).not.toContain("\\(");
    expect(turn.textContent).not.toContain("\\[");
  });

  it("draws the streaming turn the same way", () => {
    render(<ChatPanel messages={[]} onSend={() => {}} streamingText={TURN} markdown={markdown} />);
    const turn = screen.getByTestId("tutor-turn");
    expect(turn.querySelector(".katex-error")).toBeNull();
    expect(tex(screen.getByTestId("tutor-key-idea"))).toHaveLength(3);
    expect(turn.querySelectorAll(".katex-display")).toHaveLength(2);
  });
});
