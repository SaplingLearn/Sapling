// @vitest-environment jsdom
/**
 * The composer's other shapes: `answer` (an open written check) keeps the
 * same card, `tutor-input` and the round `tutor-send`, so an answer is typed
 * and sent like a message, with the check's Hint (and Skip) in its foot; and
 * `footer` stands in for it under a conversation that can only be read.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChatPanel } from "./ChatPanel";

vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));

afterEach(cleanup);

const type = (text: string) => fireEvent.change(screen.getByTestId("tutor-input"), { target: { value: text } });

const ARROW_UP = "M12 19V5M6 11l6-6 6 6";

/** Give the field the layout jsdom lacks: its line, its padding, its content's height. */
function layOut(el: HTMLElement, content: () => number) {
  el.style.lineHeight = "20px";
  el.style.paddingTop = "14px";
  el.style.paddingBottom = "6px";
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: content });
}

describe("the default composer (owner, 2026-12-05: one rounded card, a round send)", () => {
  it("the field is named Message and Send is a round arrow up, never the paper plane", () => {
    render(<ChatPanel messages={[]} onSend={() => {}} />);
    expect(screen.queryByTestId("loop-answer-box")).toBeNull();
    expect(screen.getByTestId("tutor-input").getAttribute("aria-label")).toBe("Message");
    const send = screen.getByTestId("tutor-send");
    expect(send.getAttribute("aria-label")).toBe("Send");
    expect(send.querySelector("path")?.getAttribute("d")).toBe(ARROW_UP);
    expect(send.className).toContain("rounded-full");
    // the field and the send share one card, which the composer's band holds
    const composer = screen.getByTestId("tutor-composer");
    const card = screen.getByTestId("tutor-input").parentElement!;
    expect(card.contains(send)).toBe(true);
    expect(card.className).toContain("rounded-xl");
    expect(composer.contains(card)).toBe(true);
    expect(composer.className).not.toContain("border-t");
  });

  it("Send is on (the accent) only with text to send, and off while the composer is held", () => {
    const { rerender } = render(<ChatPanel messages={[]} onSend={() => {}} />);
    const send = () => screen.getByTestId("tutor-send");
    expect(send()).toBeDisabled();
    expect(send().className).not.toContain("bg-accent");
    type("   ");
    expect(send()).toBeDisabled();
    type("why");
    expect(send()).toBeEnabled();
    expect(send().className).toContain("bg-accent");
    rerender(<ChatPanel messages={[]} onSend={() => {}} disabled />);
    expect(send()).toBeDisabled();
    expect(send().className).not.toContain("bg-accent");
  });

  it("Enter sends; Shift+Enter is a new line; Enter that ends an IME composition is not a send", () => {
    const onSend = vi.fn();
    render(<ChatPanel messages={[]} onSend={onSend} />);
    const field = screen.getByTestId("tutor-input");
    type("line one");
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("line one", [], []);
    expect((field as HTMLTextAreaElement).value).toBe("");
  });

  it("the field grows with what is typed, up to eight lines, then scrolls inside", () => {
    render(<ChatPanel messages={[]} onSend={() => {}} />);
    const field = screen.getByTestId("tutor-input");
    expect(field.getAttribute("rows")).toBe("1");
    let content = 60;
    layOut(field, () => content);
    type("three\nshort\nlines");
    expect(field.style.height).toBe("60px");
    expect(field.style.overflowY).toBe("hidden");
    content = 500;
    type("a great deal more");
    // 8 lines of 20px and the field's 14px + 6px padding
    expect(field.style.height).toBe("180px");
    expect(field.style.overflowY).toBe("auto");
  });

  it("while a reply arrives Send turns into a round Stop; without a way to stop it is a held Send", () => {
    const onStop = vi.fn();
    const { rerender } = render(<ChatPanel messages={[]} onSend={() => {}} streamingText="" onStop={onStop} />);
    const stop = screen.getByTestId("tutor-stop");
    expect(stop).toHaveAccessibleName("Stop response");
    expect(stop.className).toContain("rounded-full");
    expect(screen.queryByTestId("tutor-send")).toBeNull();
    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
    rerender(<ChatPanel messages={[]} onSend={() => {}} streamingText="" />);
    expect(screen.queryByTestId("tutor-stop")).toBeNull();
    expect(screen.getByTestId("tutor-send")).toBeDisabled();
  });
});

describe("footer (a finished session)", () => {
  it("stands where the composer was: no field, no send", () => {
    render(<ChatPanel messages={[]} onSend={() => {}} footer={<button type="button" data-testid="back">Back</button>} />);
    expect(screen.getByTestId("tutor-readonly-footer").contains(screen.getByTestId("back"))).toBe(true);
    expect(screen.queryByTestId("tutor-input")).toBeNull();
    expect(screen.queryByTestId("tutor-send")).toBeNull();
  });
});

describe("answer: an open written check (owner, 2026-12-06: the normal composer)", () => {
  it("the same card and round send: no label, frame or Submit; Enter sends the answer", () => {
    const onSend = vi.fn();
    render(<ChatPanel messages={[]} onSend={onSend} placeholder="Answer the check…"
      answer={{ label: "Your answer", graded: true, hint: <button type="button" data-testid="hint">Hint</button> }} />);
    const box = screen.getByTestId("loop-answer-box");
    expect(box.getAttribute("data-graded")).toBe("true");
    expect(box.className).toContain("rounded-xl");
    expect(box.className).not.toContain("border-brand-forest");
    expect(box.textContent).toBe("Hint");
    const field = screen.getByTestId("tutor-input");
    expect(field.getAttribute("aria-label")).toBe("Your answer");
    expect(field.getAttribute("placeholder")).toBe("Answer the check…");
    expect(field.getAttribute("rows")).toBe("1");
    const send = screen.getByTestId("tutor-send");
    expect(send.getAttribute("aria-label")).toBe("Send");
    expect(send.querySelector("path")?.getAttribute("d")).toBe(ARROW_UP);
    expect(send).toBeDisabled();
    type("6");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("6", [], []);
  });

  it("the field, then Hint and Skip where + sits, Send at the far right", () => {
    render(<ChatPanel messages={[]} onSend={() => {}}
      answer={{ label: "Your answer", graded: false,
        hint: <button type="button" data-testid="hint">Hint</button>, skip: <button type="button" data-testid="skip">Skip</button> }} />);
    const box = screen.getByTestId("loop-answer-box");
    expect(box.getAttribute("data-graded")).toBe("false");
    const [field, foot] = Array.from(box.children);
    expect(field).toBe(screen.getByTestId("tutor-input"));
    const order = Array.from(foot.querySelectorAll("button")).map((b) => b.dataset.testid);
    expect(order).toEqual(["hint", "skip", "tutor-send"]);
    expect(screen.queryByTestId("tutor-attach")).toBeNull(); // an answer carries no files
  });
});

describe("turnFoot", () => {
  it("draws quiet lines inside the tutor turn they belong to, under its text", () => {
    render(<ChatPanel messages={[{ id: "a", role: "assistant", content: "The answer: 6." }, { id: "b", role: "assistant", content: "Next." }]}
      onSend={() => {}} turnFoot={(m) => (m.id === "a" ? <p data-testid="foot">Right</p> : null)} />);
    const [first, second] = screen.getAllByTestId("tutor-turn");
    expect(first.contains(screen.getByTestId("foot"))).toBe(true);
    expect(first.lastElementChild).toBe(screen.getByTestId("foot"));
    expect(second.textContent?.trim()).toBe("Next."); // the mark's icon adds blank text
  });
});
