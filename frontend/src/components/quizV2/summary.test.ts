/**
 * What a finished session adds up to (Phase 3 step 14; spec §9.5).
 *
 * These are the numbers a student will check against their own count — "I
 * got nine right" — so an arithmetic bug here is one they notice and we do
 * not. Two rules carry most of the tests:
 *
 * - the MAIN round is the score, because counting the retry would have the
 *   quiz mark its own homework and everyone would finish near 100%;
 * - a skipped question is not a wrong one, so it costs no marks — otherwise
 *   skipping is punished harder than answering badly, and we gave them the
 *   button.
 */
import { describe, expect, it } from "vitest";

import { answersLine, clock, mainAnswer, retryAnswer, tally } from "./summary";
import type { QuizV2Item, QuizV2Response } from "@/lib/quizV2/types";

function response(over: Partial<QuizV2Response> = {}): QuizV2Response {
  return {
    id: "r1",
    item_id: "i1",
    round: "main",
    attempt: 1,
    outcome: "correct",
    credit: 1,
    hints_used: 0,
    time_ms: 30000,
    grader: "deterministic",
    ...over,
  } as QuizV2Response;
}

function item(id: string, responses: QuizV2Response[]): QuizV2Item {
  return { id, responses } as unknown as QuizV2Item;
}

// ── the main round is the score ─────────────────────────────────────────────

it("scores the first main-round answer, not the best one", () => {
  // Attempt 2 is a same-session recheck after being told it was wrong.
  const it1 = item("i1", [
    response({ attempt: 1, outcome: "wrong", credit: 0 }),
    response({ attempt: 2, outcome: "correct", credit: 1 }),
  ]);
  expect(mainAnswer(it1)?.attempt).toBe(1);
  expect(tally([it1]).score).toBe(0);
});

it("does not let the retry round change the score", () => {
  const it1 = item("i1", [
    response({ attempt: 1, outcome: "wrong", credit: 0 }),
    response({ round: "retry", attempt: 1, outcome: "correct", credit: 1 }),
  ]);
  const t = tally([it1]);
  expect(t.score).toBe(0);
  expect(t.wrong).toBe(1);
});

it("reports the retries separately, because they are worth saying", () => {
  const it1 = item("i1", [
    response({ attempt: 1, outcome: "wrong", credit: 0 }),
    response({ round: "retry", attempt: 1, outcome: "correct", credit: 1 }),
  ]);
  expect(tally([it1]).fixedOnRetry).toBe(1);
  expect(answersLine(tally([it1]))).toBe("1 missed, all right on retry");
});

it("takes the best retry answer", () => {
  const it1 = item("i1", [
    response({ attempt: 1, outcome: "wrong", credit: 0 }),
    response({ round: "retry", attempt: 1, outcome: "partial", credit: 0.5 }),
    response({ round: "retry", attempt: 2, outcome: "correct", credit: 1 }),
  ]);
  expect(retryAnswer(it1)?.credit).toBe(1);
});

// ── a skip is not a wrong answer ────────────────────────────────────────────

it("does not charge a mark for a question nobody answered", () => {
  // Counting a skip as zero makes skipping cost more than answering badly,
  // and we gave them the button.
  const t = tally([
    item("i1", [response({ credit: 1 })]),
    item("i2", []),
  ]);
  expect(t.marks).toEqual({ earned: 1, available: 1 });
  expect(t.score).toBe(1);
  expect(t.skipped).toBe(1);
  expect(t.total).toBe(2);
});

it("says how many were skipped", () => {
  const t = tally([item("i1", [response()]), item("i2", [])]);
  expect(answersLine(t)).toBe("1 correct · 1 skipped");
});

// ── the breakdown ───────────────────────────────────────────────────────────

it("counts each outcome", () => {
  const t = tally([
    item("i1", [response({ outcome: "correct", credit: 1 })]),
    item("i2", [response({ outcome: "partial", credit: 0.5 })]),
    item("i3", [response({ outcome: "wrong", credit: 0 })]),
    item("i4", [response({ outcome: "ungraded", credit: 0 })]),
  ]);
  expect([t.correct, t.partial, t.wrong, t.ungraded]).toEqual([1, 1, 1, 1]);
  expect(t.score).toBe(0.375);
});

it("counts an ungraded answer as missed in the sentence", () => {
  // "We couldn't check it" is not a question they got right, and claiming
  // otherwise would inflate the line they read first.
  const t = tally([item("i1", [response({ outcome: "ungraded", credit: 0 })])]);
  expect(answersLine(t)).toContain("1 missed");
});

it("says nothing about what did not happen", () => {
  // "0 partial" is noise on a result a student is reading quickly.
  const t = tally([item("i1", [response()])]);
  expect(answersLine(t)).toBe("1 correct");
});

it("says some rather than all when only some came right on retry", () => {
  const t = tally([
    item("i1", [
      response({ outcome: "wrong", credit: 0 }),
      response({ round: "retry", outcome: "correct", credit: 1 }),
    ]),
    item("i2", [
      response({ outcome: "wrong", credit: 0 }),
      response({ round: "retry", outcome: "wrong", credit: 0 }),
    ]),
  ]);
  expect(answersLine(t)).toBe("2 missed, 1 right on retry");
});

it("has something to say about an empty session", () => {
  expect(answersLine(tally([]))).toBe("Nothing answered yet");
  expect(tally([]).score).toBe(0);
});

// ── hints, time and confidence ──────────────────────────────────────────────

it("adds up the hints and the time of the main round only", () => {
  const t = tally([
    item("i1", [
      response({ hints_used: 2, time_ms: 10000 }),
      response({ round: "retry", hints_used: 3, time_ms: 99000 }),
    ]),
  ]);
  expect(t.hintsUsed).toBe(2);
  expect(t.timeMs).toBe(10000);
});

it("averages the stated confidence", () => {
  const t = tally([
    item("i1", [response({ wager: "unsure" })]),
    item("i2", [response({ wager: "certain" })]),
  ]);
  expect(t.confidence).toBe("fairly");
});

it("says nothing about confidence when they never stated one", () => {
  expect(tally([item("i1", [response({ wager: null })])]).confidence).toBeNull();
});

// ── formatting ──────────────────────────────────────────────────────────────

describe("clock", () => {
  it("reads like a stopwatch", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(62000)).toBe("1:02");
    expect(clock(2292000)).toBe("38:12");
  });

  it("never shows negative time", () => {
    expect(clock(-5000)).toBe("0:00");
  });
});
