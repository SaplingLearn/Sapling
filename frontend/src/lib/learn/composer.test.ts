import { describe, expect, it } from "vitest";

import { OPEN_QUESTION_ID } from "@/components/learn/loopShared";
import { CHECK_ANSWER_PLACEHOLDER } from "@/components/learn/CheckCard";
import { LOOP_ANSWER_MAX } from "@/lib/inputLimits";
import { PREQUESTION_COMPOSER_COPY, REPLY_PLACEHOLDER } from "./copy";
import { attachSourceOf, composerSpec, type ComposerInput } from "./composer";

const base: ComposerInput = {
  phase: "teach", kind: "session", claim: null, probeTyped: false, probeBusy: false, checkTyped: false,
  attemptBusy: false, hintBusy: false, checkOpen: false, guessCardOpen: false, explainDraftHeld: false, paused: null,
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
      target: "check", placeholder: CHECK_ANSWER_PLACEHOLDER, off: false,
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
    expect(spec()).toEqual({ target: "chat", placeholder: REPLY_PLACEHOLDER, off: false });
  });

  it("invites anything in a chat (board 11)", () => {
    expect(spec({ kind: "chat" }).placeholder).toBe("Ask anything…");
    // a paused chat says which pause is on instead
    expect(spec({ kind: "chat", paused: { resetAt: null, sessionCapped: false } }).placeholder)
      .toBe("Tutor chat is paused — check answers still count.");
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

describe("a quiz question in the chat (tutor/inChat)", () => {
  const claim = { placeholder: "Type your answer…", off: false, max: 400, describedBy: "q1", send: () => {} };

  it("holds the composer for its typed answer, whatever else is open", () => {
    expect(spec({ claim })).toEqual({
      target: "claim", placeholder: "Type your answer…", off: false, max: 400, describedBy: "q1",
    });
    // it outranks the check-in, an open written check and a paused chat
    expect(spec({ claim, phase: "probe", probeTyped: true }).target).toBe("claim");
    expect(spec({ claim, checkTyped: true }).target).toBe("claim");
    expect(spec({ claim, paused: { resetAt: null, sessionCapped: false } }).placeholder).toBe("Type your answer…");
  });

  it("is held when the question says so (a run's quiet hold)", () => {
    expect(spec({ claim: { ...claim, off: true } }).off).toBe(true);
  });
});

describe("the composer's \"+\"", () => {
  it("offers the student's files and the course's, and a Library link back to where it came from", () => {
    const docs = [{ id: "d1" }] as never;
    expect(attachSourceOf(docs, "c1", null, true, "/learn?resume=s1")).toEqual({
      documents: docs, courseId: "c1", courses: null, uploadHref: "/library?return=%2Flearn%3Fresume%3Ds1",
    });
  });

  it("offers no upload link while the Library is hidden (hide_library)", () => {
    expect(attachSourceOf(null, null, null, false).uploadHref).toBeNull();
  });
});
