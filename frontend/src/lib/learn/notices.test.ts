import { describe, expect, it } from "vitest";

import type { LoopGoalProgress } from "@/lib/api";
import { canRefreshPractice, exhaustedPracticeAttempt, topicOfferOf } from "./notices";

const offer = (over: Partial<Parameters<typeof topicOfferOf>[1]> = {}) =>
  topicOfferOf("Gradient descent", {
    sessionId: "s1", teaching: true, starting: false, sessionsListed: true, listedTopic: "Something else", ...over,
  });

describe("the deep link's \"learn this\" offer (F3)", () => {
  it("is offered once a session is teaching and its sessions are listed", () => {
    expect(offer()).toBe("Gradient descent");
  });

  it("is never offered for the session that is already on the link's topic", () => {
    expect(offer({ listedTopic: "  gradient DESCENT " })).toBeNull();
  });

  it("waits for a session, for teaching, for the start to finish and for the list", () => {
    expect(offer({ sessionId: null })).toBeNull();
    expect(offer({ teaching: false })).toBeNull();
    expect(offer({ starting: true })).toBeNull();
    expect(offer({ sessionsListed: false })).toBeNull();
  });

  it("is nothing without a topic on the link", () => {
    expect(topicOfferOf("", { sessionId: "s1", teaching: true, starting: false, sessionsListed: true, listedTopic: null })).toBeNull();
  });
});

describe("a concept whose practice is exhausted", () => {
  const progress = { attempted_node_ids: ["a"] } as LoopGoalProgress;

  it("is noted only once the student has tried it", () => {
    expect(exhaustedPracticeAttempt(["a"], progress)).toBe(true);
    expect(exhaustedPracticeAttempt(["b"], progress)).toBe(false);
    expect(exhaustedPracticeAttempt(["a"], null)).toBe(false);
    expect(exhaustedPracticeAttempt([], progress)).toBe(false);
  });
});

describe("\"Refresh practice\"", () => {
  it("is offered while the plan is on screen", () => {
    expect(canRefreshPractice("plan", false, false, false)).toBe(true);
  });

  it("is offered between checks, but not over an open check or owed feedback", () => {
    expect(canRefreshPractice("teach", true, false, false)).toBe(true);
    expect(canRefreshPractice("check", true, true, false)).toBe(false);
    expect(canRefreshPractice("feedback", true, false, true)).toBe(false);
  });

  it("is not offered during the check-in or after the wrap-up", () => {
    expect(canRefreshPractice("probe", false, false, false)).toBe(false);
    expect(canRefreshPractice("close", false, false, false)).toBe(false);
  });
});
