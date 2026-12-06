// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopPrequestion, LoopSelfExplain } from "@/lib/api";
import { useLoopPrompts } from "./useLoopPrompts";

const guess = (over: Partial<LoopPrequestion> = {}) =>
  ({ question_hash: "pq1", text: "What do you expect?", ...over }) as LoopPrequestion;

function setup() {
  const pushed: ChatMsg[] = [];
  const push = vi.fn((row: ChatMsg) => { pushed.push(row); });
  const hook = renderHook(() => useLoopPrompts(push));
  return { ...hook, push, pushed };
}

describe("a guess the server just posed (spec §13 A138)", () => {
  it("opens the card and mirrors its saved pose into the log", () => {
    const { result, pushed } = setup();
    act(() => result.current.show(guess()));
    expect(result.current.prequestion?.question_hash).toBe("pq1");
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({ role: "assistant", content: "What do you expect?" });
  });

  it("holds the composer until it is answered", () => {
    const { result } = setup();
    act(() => result.current.show(guess()));
    expect(result.current.guessCardOpen).toBe(true);
    act(() => result.current.setPrequestion(guess({ answered: true })));
    expect(result.current.guessCardOpen).toBe(false);
  });

  it("ignores a payload with no question, and mirrors nothing when it carries no pose", () => {
    const { result, push } = setup();
    act(() => result.current.show(null));
    act(() => result.current.show(undefined));
    act(() => result.current.show({ text: "orphan" } as LoopPrequestion));
    expect(result.current.prequestion).toBeNull();

    act(() => result.current.show(guess({ text: "" })));
    expect(result.current.prequestion?.question_hash).toBe("pq1");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("letting go of the session's view", () => {
  it("closes both prompts and their busy and saved states", () => {
    const { result } = setup();
    act(() => {
      result.current.show(guess());
      result.current.setGuessBusy(true);
      result.current.setSelfExplain({ prompt_id: "sx1" } as LoopSelfExplain);
      result.current.setExplainBusy(true);
      result.current.setExplainSaved(true);
    });

    act(() => result.current.reset());
    expect(result.current.prequestion).toBeNull();
    expect(result.current.guessBusy).toBe(false);
    expect(result.current.selfExplain).toBeNull();
    expect(result.current.explainBusy).toBe(false);
    expect(result.current.explainSaved).toBe(false);
  });
});
