// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { LoopPendingGrade } from "@/lib/api";
import { EMPTY_DRAFT } from "./messages";
import { useLoopAttempt } from "./useLoopAttempt";

const grade = { kind: "check", question_hash: "qh" } as LoopPendingGrade;

describe("the check card's state", () => {
  it("starts with an empty draft and nothing posed", () => {
    const { result } = renderHook(() => useLoopAttempt());
    expect(result.current.draft).toEqual(EMPTY_DRAFT);
    expect(result.current.hint).toBeNull();
    expect(result.current.pendingGrade).toBeNull();
    expect(result.current.verdict).toBeNull();
  });

  it("frees the box and clears the hint when the item is graded or closed", () => {
    const { result } = renderHook(() => useLoopAttempt());
    act(() => {
      result.current.setDraft({ ...EMPTY_DRAFT, answer: "42" });
      result.current.setHint({ reply: "a hint" });
    });
    act(() => result.current.clearPose());
    expect(result.current.draft).toEqual(EMPTY_DRAFT);
    expect(result.current.hint).toBeNull();
  });
});

describe("dropping an earned-but-unspent hint grant", () => {
  it("bumps the epoch, forgets the grant and stops the request", () => {
    const { result } = renderHook(() => useLoopAttempt());
    act(() => {
      result.current.earnedHint.current = { sessionId: "s1", questionHash: "qh", rung: 4 };
      result.current.setHintBusy(true);
      result.current.setHintRetry(true);
    });
    const epoch = result.current.hintEpoch.current;

    act(() => result.current.invalidateHint());
    expect(result.current.hintEpoch.current).toBe(epoch + 1);
    expect(result.current.earnedHint.current).toBeNull();
    expect(result.current.hintBusy).toBe(false);
    expect(result.current.hintRetry).toBe(false);
  });
});

describe("letting go of the session's view", () => {
  it("clears the draft, the hint, the status line, the grade and the verdict", () => {
    const { result } = renderHook(() => useLoopAttempt());
    act(() => {
      result.current.setDraft({ ...EMPTY_DRAFT, answer: "42" });
      result.current.setBusy(true);
      result.current.setHint({ denied: "no_genuine_attempt" });
      result.current.setNote("waiting");
      result.current.setCheckBusy(true);
      result.current.setFeedbackPending(true);
      result.current.setPendingGrade(grade);
      result.current.setVerdict({ verdict: "correct", nodeId: "n1" });
      result.current.countedAttempt.current = "qh:42";
    });

    act(() => result.current.reset());
    expect(result.current.draft).toEqual(EMPTY_DRAFT);
    expect(result.current.busy).toBe(false);
    expect(result.current.hint).toBeNull();
    expect(result.current.note).toBeNull();
    expect(result.current.checkBusy).toBe(false);
    expect(result.current.feedbackPending).toBe(false);
    expect(result.current.pendingGrade).toBeNull();
    expect(result.current.verdict).toBeNull();
    expect(result.current.countedAttempt.current).toBeNull();
  });
});
