// @vitest-environment jsdom
/**
 * The turns: a tutor turn is plain text on the page with no box (owner,
 * 2026-12-05), beside the tutor's clover (owner, 2026-12-08); the student's
 * own message is an accent bubble on the right. The key idea keeps its
 * labelled block.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/dynamic", () => ({
  default: () => ({ children }: { children: string }) => <div data-testid="md">{children}</div>,
}));

import { ChatPanel, PageTurn, type ChatMsg } from "./ChatPanel";

afterEach(cleanup);

const MESSAGES: ChatMsg[] = [
  { id: "t1", role: "assistant", content: "Key idea: Every recursive call needs a base case.\n\nWhat happens without one?" },
  { id: "t2", role: "assistant", content: "Think about factorial(0)." },
  { id: "u1", role: "user", content: "It never stops?" },
];

describe("ChatPanel: the design's turns", () => {
  it("draws a tutor turn as plain text, no box, beside the tutor's clover", () => {
    render(<ChatPanel messages={MESSAGES} onSend={() => {}} />);
    const [first, second] = screen.getAllByTestId("tutor-turn");
    for (const turn of [first, second]) {
      const mark = within(turn).getByTestId("tutor-mark");
      expect(mark.getAttribute("aria-hidden")).toBe("true");
      expect(mark.querySelector("svg")).not.toBeNull();
      expect(mark).toHaveTwStyle({ position: "absolute" });
      expect(turn).toHaveTwStyle({ position: "relative", paddingLeft: "44px" });
      const text = mark.nextElementSibling!;
      const classes = text.className.split(/\s+/);
      expect(classes.filter((c) => c === "border" || c.startsWith("bg-") || c.startsWith("rounded"))).toEqual([]);
    }
    expect(within(first).getByTestId("tutor-key-idea").textContent).toBe("Key idea: Every recursive call needs a base case.");
    expect(first.textContent).toContain("What happens without one?");
  });

  it("keeps the student's message an accent bubble on the right", () => {
    render(<ChatPanel messages={MESSAGES} onSend={() => {}} />);
    const mine = screen.getByText("It never stops?");
    expect(mine.dataset.role).toBe("user");
    expect(mine).toHaveTwStyle({ alignSelf: "flex-end" });
  });

  it("draws a streaming reply as a turn too, with the typing dots", () => {
    render(<ChatPanel messages={[]} onSend={() => {}} streamingText="" />);
    expect(screen.getByTestId("tutor-turn").textContent).toContain("Thinking…");
  });

  it("keeps a turn that is shown elsewhere in the log but unpainted", () => {
    render(<ChatPanel messages={[{ ...MESSAGES[0], visuallyHidden: true }]} onSend={() => {}} />);
    const turn = screen.getByTestId("tutor-turn");
    expect(turn.dataset.visuallyHidden).toBe("true");
    expect(turn.className).toContain("sr-only");
  });

  it("carries content after a message and at the end of the log", () => {
    render(<ChatPanel messages={MESSAGES} onSend={() => {}} afterMessage={(m) => (m.id === "t1" ? <p>after t1</p> : null)} tail={<p>the tail</p>} />);
    const log = screen.getByRole("log");
    const text = log.textContent ?? "";
    expect(text.indexOf("after t1")).toBeLessThan(text.indexOf("Think about factorial(0)."));
    expect(within(screen.getByTestId("chat-footer")).getByText("the tail")).toBeTruthy();
  });
});

describe("PageTurn", () => {
  it("keeps a plain turn's own line breaks", () => {
    render(<PageTurn plain testId="greeting">{"Welcome.\n\nA quick check-in first."}</PageTurn>);
    const body = screen.getByTestId("greeting");
    expect(body.className).toContain("whitespace-pre-wrap");
    expect(body.textContent).toBe("Welcome.\n\nA quick check-in first.");
  });
});
