import { describe, expect, it } from "vitest";

import { OPEN_QUESTION_ID } from "@/components/learn/loopShared";
import { LOOP_ANSWER_MAX } from "@/lib/inputLimits";
import { PREQUESTION_COMPOSER_COPY } from "./copy";
import { composerSpec, type ComposerInput } from "./composer";

const base: ComposerInput = {
  phase: "teach", probeTyped: false, probeBusy: false, checkTyped: false, attemptBusy: false,
  hintBusy: false, checkOpen: false, guessCardOpen: false, explainDraftHeld: false, paused: null,
};
const spec = (over: Partial<ComposerInput> = {}) => composerSpec({ ...base, ...over });

describe("during the check-in", () => {
  it("is the written question's answer box, described by the question", () => {
    expect(spec({ phase: "probe", probeTyped: true })).toEqual({
      target: "probe", placeholder: "Type your answer…", off: false,
      max: LOOP_ANSWER_MAX, describedBy: OPEN_QUESTION_ID,
    });
  });

  it("offers to answer a multiple-choice question in words, and describes nothing", () => {
    const s = spec({ phase: "probe", probeTyped: false });
    expect(s.placeholder).toBe("Or answer in your own words…");
    expect(s.describedBy).toBeUndefined();
    // off: a card-only question is answered on the card
    expect(s.off).toBe(true);
  });

  it("is held while the answer is in flight", () => {
    expect(spec({ phase: "probe", probeTyped: true, probeBusy: true }).off).toBe(true);
  });
});

describe("with a written check posed", () => {
  it("is that check's answer box", () => {
    expect(spec({ checkTyped: true })).toEqual({
      target: "check", placeholder: "Type your answer…", off: false,
      max: LOOP_ANSWER_MAX, describedBy: OPEN_QUESTION_ID,
    });
  });

  it("is held while the answer or a hint is in flight", () => {
    expect(spec({ checkTyped: true, attemptBusy: true }).off).toBe(true);
    expect(spec({ checkTyped: true, hintBusy: true }).off).toBe(true);
  });
});

describe("as the chat", () => {
  it("invites a reply while teaching", () => {
    expect(spec()).toEqual({ target: "chat", placeholder: "Reply to Clov…", off: false });
  });

  it("asks about the open card-only check, and holds (K06)", () => {
    const s = spec({ checkOpen: true });
    expect(s.placeholder).toBe("Ask about the question…");
    expect(s.off).toBe(true);
  });

  it("points at the open guess card first (A138)", () => {
    expect(spec({ guessCardOpen: true, checkOpen: true }).placeholder).toBe("Ask about the question…");
    expect(spec({ guessCardOpen: true }).placeholder).toBe(PREQUESTION_COMPOSER_COPY);
    expect(spec({ guessCardOpen: true }).off).toBe(true);
  });

  it("invites plan edits while the plan is on screen", () => {
    expect(spec({ phase: "plan" })).toEqual({ target: "chat", placeholder: "Say what to change, or start the plan…", off: false });
  });

  it("says which pause is on (A20/A26, K11)", () => {
    expect(spec({ paused: { resetAt: null, sessionCapped: false } }).placeholder)
      .toBe("Tutor chat is paused — check answers still count.");
    expect(spec({ paused: { resetAt: null, sessionCapped: false, aiLimit: true } }).placeholder)
      .toBe("AI features are paused until today's limit resets.");
  });

  it("is held by a loading hint, an unsent explanation and a closed session", () => {
    expect(spec({ hintBusy: true }).off).toBe(true);
    expect(spec({ explainDraftHeld: true }).off).toBe(true);
    expect(spec({ phase: "close" }).off).toBe(true);
  });
});
