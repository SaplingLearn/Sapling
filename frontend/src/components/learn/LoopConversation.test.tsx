// @vitest-environment jsdom
/**
 * A switch's skeleton (owner, 2026-12-07: the chat went blank while the next
 * one loaded): while the session is on its way the log holds the skeleton and
 * none of its rows, the composer waits under it, and its history landing
 * swaps the skeleton for the messages and still jumps to the end.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { ChatMsg } from "../chat/ChatPanel";
import { LoopConversation } from "./LoopConversation";

vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));

const noop = () => {};
const history: ChatMsg[] = [
  { id: "m1", role: "assistant", content: "welcome back" },
  { id: "m2", role: "user", content: "graphs?" },
];

function conversation(loading: boolean, messages: ChatMsg[]) {
  return (
    <LoopConversation loading={loading} messages={messages} sessionKey="s3" composerRef={{ current: null }}
      composer={{ target: "chat", placeholder: "Ask or respond…", off: false }} onSend={noop}
      afterMessage={() => null} turnFoot={() => null} head={<p>a note</p>} tail={<p>the tail</p>}
      streamingText={null} streamingActivity={[]} onOpenActivity={noop} onStop={noop} onRetry={noop}
      disabled={false} draftSeed="" draftSeedKey={0} />
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: noop, removeEventListener: noop }));
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LoopConversation while a switch brings it", () => {
  it("shows the skeleton in the log, none of its rows, and a composer that waits", () => {
    render(conversation(true, history));
    expect(screen.getByTestId("tutor-conversation-loading")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading the conversation" })).toBeTruthy();
    expect(screen.queryByText("welcome back")).toBeNull();
    expect(screen.queryByText("a note")).toBeNull();
    expect(screen.queryByText("the tail")).toBeNull();
    expect((screen.getByTestId("tutor-input") as HTMLTextAreaElement).disabled).toBe(true);
  });

  it("its history landing replaces the skeleton and jumps to the end", () => {
    const { rerender } = render(conversation(true, []));
    const log = screen.getByTestId("tutor-messages");
    Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => 1000 });
    Object.defineProperty(log, "clientHeight", { configurable: true, get: () => 400 });
    log.scrollTop = 0;
    rerender(conversation(false, history));
    expect(screen.queryByTestId("tutor-conversation-loading")).toBeNull();
    expect(screen.getByText("welcome back")).toBeTruthy();
    expect(screen.getByText("the tail")).toBeTruthy();
    expect(log.scrollTop).toBe(1000);
    expect((screen.getByTestId("tutor-input") as HTMLTextAreaElement).disabled).toBe(false);
  });
});
