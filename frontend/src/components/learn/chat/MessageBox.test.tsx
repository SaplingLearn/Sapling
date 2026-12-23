// @vitest-environment jsdom
/**
 * The Tutor's message box (home and course page): the composer's card
 * (chat/ComposerFrames.tsx), with a round arrow-up Send that is on only with
 * text, Enter to send, Shift+Enter for a new line, and a field that grows.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MessageBox } from "./MessageBox";

afterEach(cleanup);

function box(over: Partial<React.ComponentProps<typeof MessageBox>> = {}) {
  const onSend = vi.fn();
  render(<MessageBox placeholder="Ask…" busy={false} onSend={onSend} testId="chat-home-box" {...over} />);
  return { onSend, field: screen.getByTestId("chat-home-box-input") as HTMLTextAreaElement, send: screen.getByTestId("chat-home-box-send") };
}

describe("MessageBox", () => {
  it("is one rounded card holding the field and a round Send with an arrow up", () => {
    const { field, send } = box();
    const card = screen.getByTestId("chat-home-box");
    expect(card.className).toContain("rounded-xl");
    expect(card.contains(field)).toBe(true);
    expect(send).toHaveAccessibleName("Send");
    expect(send.className).toContain("rounded-full");
    expect(send.querySelector("path")?.getAttribute("d")).toBe("M12 19V5M6 11l6-6 6 6");
  });

  it("Send is on only with text, and held while busy", () => {
    const { field, send } = box();
    expect(send).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(field, { target: { value: "  " } });
    expect(send).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(field, { target: { value: "heaps" } });
    expect(send).toHaveAttribute("aria-disabled", "false");
    expect(send.className).toContain("bg-accent");
    cleanup();
    const held = box({ busy: true });
    fireEvent.change(held.field, { target: { value: "heaps" } });
    expect(held.send).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(held.send);
    expect(held.onSend).not.toHaveBeenCalled();
  });

  it("Enter sends what is typed; Shift+Enter and an IME's Enter do not", () => {
    const { field, onSend } = box();
    fireEvent.change(field, { target: { value: " recursion " } });
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("recursion", [], []);
  });

  it("grows with what is typed, up to eight lines, then scrolls inside", () => {
    const { field } = box();
    field.style.lineHeight = "24px";
    field.style.paddingTop = "16px";
    field.style.paddingBottom = "6px";
    let content = 100;
    Object.defineProperty(field, "scrollHeight", { configurable: true, get: () => content });
    fireEvent.change(field, { target: { value: "a\nb\nc" } });
    expect(field.style.height).toBe("100px");
    content = 900;
    fireEvent.change(field, { target: { value: "a\nb\nc\nd\ne\nf\ng\nh\ni\nj" } });
    expect(field.style.height).toBe(`${24 * 8 + 22}px`);
    expect(field.style.overflowY).toBe("auto");
  });
});
