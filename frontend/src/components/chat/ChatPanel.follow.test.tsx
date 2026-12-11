// @vitest-environment jsdom
/**
 * The log follows its end without snapping (followBottom.ts, streamKeys.ts):
 *   - the streamed reply and the saved turn that replaces it are one DOM node;
 *   - a retry that drops an older turn from the middle of the log never
 *     duplicates a key;
 *   - a new conversation (`sessionKey`) jumps to its end, while a row
 *     appearing or leaving at the log's start neither jumps nor remounts the
 *     streaming row;
 *   - growth right after a jump jumps with it, later growth eases;
 *   - a shrink the browser clamps is held by the cushion, even when the clamp's
 *     scroll event arrives before the observer;
 *   - focus moved by code jumps the view only when the student is not
 *     following the end.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ChatPanel, type ChatMsg } from "./ChatPanel";
import { focusInLog } from "./followBottom";

vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));

const noop = () => {};
const user = (id: string, content = id): ChatMsg => ({ id, role: "user", content });
const tutor = (id: string, content = id, over: Partial<ChatMsg> = {}): ChatMsg => ({ id, role: "assistant", content, ...over });

function panel(messages: ChatMsg[], streamingText: string | null, sessionKey = "s1", tail?: React.ReactNode) {
  return <ChatPanel messages={messages} onSend={noop} streamingText={streamingText} sessionKey={sessionKey} tail={tail} />;
}

/** Give an element the box jsdom never lays out. */
function box(el: HTMLElement, sizes: Partial<Record<"scrollHeight" | "clientHeight" | "offsetHeight", () => number>>) {
  for (const [prop, get] of Object.entries(sizes)) Object.defineProperty(el, prop, { configurable: true, get });
}

let frames: FrameRequestCallback[] = [];
let resized: (() => void) | null = null;
let now = 1000;

beforeEach(() => {
  frames = [];
  resized = null;
  now = 1000;
  // motion on (vitest.setup.ts defaults to reduced), frames held, the observer's callback in hand, a clock
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: noop, removeEventListener: noop }));
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: () => void) { resized = cb; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(performance, "now").mockImplementation(() => now);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the streamed reply and its saved turn", () => {
  it("are the same DOM node", () => {
    const { rerender } = render(panel([user("u1")], "Hel"));
    const streaming = screen.getByTestId("tutor-turn");
    rerender(panel([user("u1"), tutor("a1", "Hello")], null));
    const turns = screen.getAllByTestId("tutor-turn");
    expect(turns).toHaveLength(1);
    expect(turns[0]).toBe(streaming);
    expect(turns[0]).toHaveTextContent("Hello");
  });

  it("keeps the node for an interrupted turn, and no key repeats after a retry drops an older turn", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const a1 = tutor("a1", "part", { interrupted: true, retryText: "q1" });
    const { rerender } = render(panel([user("u1", "q1")], ""));
    rerender(panel([user("u1", "q1"), a1], null));
    rerender(panel([user("u1", "q1"), a1, user("u2")], ""));
    rerender(panel([user("u1", "q1"), a1, user("u2"), tutor("a2")], null));
    // Retry on the OLDER interrupted turn: its pair leaves the middle of the log, the message is sent again
    rerender(panel([user("u2"), tutor("a2"), user("u3", "q1")], ""));
    const streaming = screen.getAllByTestId("tutor-turn")[1];
    rerender(panel([user("u2"), tutor("a2"), user("u3", "q1"), tutor("a3", "answer")], null));
    expect(screen.getAllByTestId("tutor-turn")[1]).toBe(streaming);
    const dupes = errors.mock.calls.filter((c) => c.some((a) => typeof a === "string" && a.includes("same key")));
    expect(dupes).toEqual([]);
  });
});

describe("following the end", () => {
  function sized(height = 1000, client = 400) {
    const log = screen.getByTestId("tutor-messages");
    const content = log.firstElementChild as HTMLElement;
    const size = { height, client, body: height };
    box(log, { scrollHeight: () => size.height, clientHeight: () => size.client });
    box(content, { offsetHeight: () => size.body });
    return { log, content, size };
  }

  it("jumps when the conversation changes; a row appearing or leaving at the start neither jumps nor remounts the stream", () => {
    const opener = tutor("opener", "Here is the plan");
    const { rerender } = render(panel([opener, user("u1")], "x"));
    const { log } = sized();
    log.scrollTop = 0;
    const streaming = screen.getAllByTestId("tutor-turn").at(-1);

    rerender(panel([user("u1")], "xy")); // the plan went null: its opener row leaves
    expect(screen.getAllByTestId("tutor-turn").at(-1)).toBe(streaming);
    rerender(panel([opener, user("u1")], "xyz")); // the plan loaded again
    expect(screen.getAllByTestId("tutor-turn").at(-1)).toBe(streaming);
    expect(log.scrollTop).toBe(0); // eased (a frame queued), never jumped
    expect(frames.length).toBeGreaterThan(0);

    rerender(panel([user("b1"), tutor("b2")], null, "s2"));
    expect(log.scrollTop).toBe(1000);
  });

  it("jumps with what still grows just after a jump, then eases", () => {
    render(panel([user("u1"), tutor("a1")], null));
    const { log, size } = sized(1000);
    resized?.(); // the history laying out right after the session opened
    expect(log.scrollTop).toBe(1000);

    now += 1000; // quiet since: a card growing at the end eases in
    log.scrollTop = 600;
    size.height = 1200;
    size.body = 1200;
    resized?.();
    expect(log.scrollTop).toBe(600);
    expect(frames.length).toBeGreaterThan(0);
    for (let i = 0; i < 40 && frames.length; i++) {
      now += 16;
      frames.shift()?.(now);
    }
    expect(log.scrollTop).toBeGreaterThan(790);
  });

  it("holds a clamped shrink in the cushion, even when the clamp's scroll event comes first", () => {
    const animate = vi.fn(() => ({ cancel: noop, playState: "running" }));
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
    try {
      render(panel([user("u1"), tutor("a1")], null));
      const { log, size } = sized(1000);
      resized?.();
      now += 1000;
      log.scrollTop = 600; // at the end
      fireEvent.scroll(log);

      // a card at the end collapses by 80px; the browser clamps the view to the new end and its scroll event lands first
      size.height = 920;
      size.body = 920;
      log.scrollTop = 520;
      fireEvent.scroll(log);
      resized?.();
      expect(animate).toHaveBeenCalledTimes(1);
      expect((animate.mock.calls[0] as unknown[])[0]).toEqual([{ height: "80px" }, { height: "0px" }]);
      expect(log.scrollTop).toBe(600);

      // reading history: a shrink the clamp does not reach is the browser's (its scroll anchoring stays)
      log.scrollTop = 100;
      fireEvent.scroll(log);
      size.height = 900;
      size.body = 900;
      resized?.();
      expect(animate).toHaveBeenCalledTimes(1);
      expect(log.scrollTop).toBe(100);
    } finally {
      delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    }
  });

  it("focuses without moving the view while following the end, and scrolls focus into view otherwise", () => {
    render(panel([user("u1"), tutor("a1")], null, "s1", <button type="button">Answer</button>));
    const { log } = sized(1000);
    const button = screen.getByRole("button", { name: "Answer" });
    const focus = vi.spyOn(button, "focus");
    button.getBoundingClientRect = () => ({ top: 650, bottom: 690 } as DOMRect); // in the last screenful
    log.getBoundingClientRect = () => ({ top: 0, bottom: 400 } as DOMRect);

    log.scrollTop = 600;
    fireEvent.scroll(log);
    focusInLog(button);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });

    log.scrollTop = 100; // the student scrolled up: let go
    fireEvent.scroll(log);
    focusInLog(button);
    expect(focus).toHaveBeenLastCalledWith();
  });
});
