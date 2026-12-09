/**
 * The session machine (Phase 3 step 2; spec §9).
 *
 * Every rule here is one a component would otherwise re-implement as a
 * `disabled={...}` expression. These tests are the reason it only exists
 * once: each asserts a rule from §9.2, so a component that asks the machine
 * gets the same answer as every other component.
 */
import { describe, expect, it } from "vitest";

import {
  HINTS_PER_ITEM,
  MAX_ATTEMPTS,
  canCheck,
  canHint,
  canSkip,
  canTryAgain,
  currentItem,
  initialState,
  isLastItem,
  needsSelfAssess,
  needsWager,
  offersSkip,
  progress,
  reduce,
  retryFollows,
  showsXp,
  type QuizV2Event,
  type QuizV2State,
} from "./machine";
import type { QuizV2AnswerResult, QuizV2Item } from "./types";

const item = (id: string, over: Partial<QuizV2Item> = {}): QuizV2Item => ({
  id,
  session_id: "qs_1",
  position: 0,
  type: "mc",
  difficulty: "medium",
  payload: {},
  recommended_ms: 45_000,
  responses: [],
  ...over,
});

const result = (over: Partial<QuizV2AnswerResult> = {}): QuizV2AnswerResult => ({
  outcome: "correct",
  credit: 1,
  feedback: { verdict: "correct", explanation: "", parts: [] },
  key: {},
  mastery: { moved: true, concepts: [] },
  xp: { delta: 10, total: 100, enabled: true },
  can_try_again: false,
  ...over,
});

const run = (events: QuizV2Event[], from: QuizV2State = initialState) =>
  events.reduce(reduce, from);

/** A session mid-flight, on its first of three questions. */
const answering = (over: Partial<QuizV2State> = {}): QuizV2State => ({
  ...run([
    {
      type: "session/loaded",
      view: {
        session: {
          id: "qs_1",
          entry: "builder",
          status: "ready",
          length: "quick",
          preset: "learn",
          types: ["mc"],
          stopwatch_on: true,
          elapsed_ms: 0,
          budget_ms: 1000,
        },
        items: [item("qi_1"), item("qi_2"), item("qi_3")],
        resume_position: 0,
      },
    },
    { type: "session/start" },
  ]),
  ...over,
});

describe("generation", () => {
  it("shows each step as it arrives", () => {
    const state = run([
      { type: "generation/step", step: "read", detail: "42 passages" },
    ]);
    expect(state.step).toBe("read");
    expect(state.stepDetail).toBe("42 passages");
  });

  it("collects the tips rather than replacing them", () => {
    const state = run([
      { type: "generation/tip", text: "one" },
      { type: "generation/tip", text: "two" },
    ]);
    expect(state.tips).toEqual(["one", "two"]);
  });

  it("remembers that a session came up short", () => {
    // §11: so the client can say "we could only build 9 of 12" rather than
    // letting a student wonder why their quiz is shorter than they asked.
    const state = run([{ type: "generation/done", short: true }]);
    expect(state.short).toBe(true);
    expect(state.generation).toBe("done");
  });

  it("an error ends in the error phase with its retryability", () => {
    const state = run([
      { type: "generation/error", code: "QUIZ_V2_NOT_ENOUGH_ITEMS", retryable: false },
    ]);
    expect(state.phase).toBe("error");
    expect(state.error).toEqual({
      code: "QUIZ_V2_NOT_ENOUGH_ITEMS",
      retryable: false,
    });
  });
});

/** A session row, as `GET /sessions/{id}` returns it. */
const sessionRow = (over: Record<string, unknown> = {}) => ({
  id: "qs_1",
  entry: "builder",
  status: "generating" as const,
  length: "quick" as const,
  preset: "learn",
  types: ["mc" as const],
  stopwatch_on: true,
  elapsed_ms: 0,
  budget_ms: 1000,
  ...over,
});

/** A session whose questions are still being written: five planned. */
const beingWritten = (items: QuizV2Item[] = [], over: Record<string, unknown> = {}) =>
  run([
    {
      type: "session/loaded",
      view: {
        session: sessionRow({
          generation_json: { state: "running", wanted: 5 },
          plan: { slots: [0, 1, 2, 3, 4].map((position) => ({ position, type: "mc" })) },
          ...over,
        }),
        items,
        resume_position: items.length ? items[0].position : null,
      },
    },
  ]);

describe("questions that arrive one at a time (handoff §10.3)", () => {
  it("a session with no questions yet waits on Building your quiz", () => {
    // No screen to confirm the quiz on: it starts when it has a question.
    const state = beingWritten();
    expect(state.phase).toBe("building");
    expect(state.begun).toBe(false);
    expect(state.generation).toBe("running");
    expect(state.wanted).toBe(5);
  });

  it("the first question arriving does not start the quiz by itself", () => {
    // The start is a request, and the screen makes it. Until the server
    // has answered, the student is still on Building.
    const state = run(
      [{ type: "generation/items", items: [item("qi_0", { position: 0 })] }],
      beingWritten(),
    );
    expect(state.phase).toBe("building");
    expect(state.begun).toBe(false);
    const started = run([{ type: "session/start" }], state);
    expect(started.phase).toBe("answering");
    expect(currentItem(started)?.id).toBe("qi_0");
  });

  it("new questions go after the ones already here, whatever their slot", () => {
    // Slot 3 was ready before slot 1. Sorting would slide slot 1 in under
    // a student who is answering slot 3.
    const first = [item("qi_0", { position: 0 }), item("qi_3", { position: 3 })];
    const state = run(
      [
        { type: "session/start" },
        { type: "item/next" },
        {
          type: "generation/items",
          items: [
            item("qi_0", { position: 0 }),
            item("qi_1", { position: 1 }),
            item("qi_2", { position: 2 }),
            item("qi_3", { position: 3 }),
          ],
        },
      ],
      beingWritten(first),
    );
    expect(state.items.map((i) => i.id)).toEqual(["qi_0", "qi_3", "qi_1", "qi_2"]);
    expect(currentItem(state)?.id).toBe("qi_3");
  });

  it("a list with nothing new changes nothing", () => {
    const before = beingWritten([item("qi_0")]);
    expect(run([{ type: "generation/items", items: [item("qi_0")] }], before)).toBe(before);
  });

  it("the count is the plan's while the questions are still coming", () => {
    // "Question 1 of 2" turning into "of 5" as the student watched would be
    // the count being wrong twice.
    const state = run([{ type: "session/start" }], beingWritten([item("qi_0"), item("qi_1")]));
    expect(progress(state).total).toBe(5);
    expect(isLastItem(run([{ type: "item/next" }], state))).toBe(false);
  });

  it("and the real number once they have stopped", () => {
    const state = run(
      [{ type: "session/start" }, { type: "generation/done", short: true }],
      beingWritten([item("qi_0"), item("qi_1"), item("qi_2")]),
    );
    expect(progress(state).total).toBe(3);
    expect(state.short).toBe(true);
  });

  it("a student who catches up with the writer waits rather than finishing", () => {
    const state = run(
      [{ type: "session/start" }, { type: "item/next" }],
      beingWritten([item("qi_0")]),
    );
    expect(state.phase).toBe("building");
    expect(currentItem(state)).toBeNull();
  });

  it("and is given the next question when it lands", () => {
    const state = run(
      [
        { type: "session/start" },
        { type: "item/next" },
        { type: "generation/items", items: [item("qi_0"), item("qi_1", { position: 1 })] },
      ],
      beingWritten([item("qi_0")]),
    );
    expect(state.phase).toBe("answering");
    expect(currentItem(state)?.id).toBe("qi_1");
  });

  it("and finishes if no more are coming", () => {
    const state = run(
      [
        { type: "session/start" },
        { type: "item/next" },
        { type: "generation/done", short: true },
      ],
      beingWritten([item("qi_0")]),
    );
    expect(state.phase).toBe("summary");
  });

  it("a generation that fails before Start is an error", () => {
    const state = run(
      [{ type: "generation/error", code: "QUIZ_V2_NOT_ENOUGH_ITEMS", retryable: false }],
      beingWritten(),
    );
    expect(state.phase).toBe("error");
  });

  it("a generation that fails under a started quiz only ends it early", () => {
    // The questions in front of the student are real.
    const state = run(
      [
        { type: "session/start" },
        { type: "generation/error", code: "QUIZ_V2_GENERATION_FAILED", retryable: true },
      ],
      beingWritten([item("qi_0"), item("qi_1")]),
    );
    expect(state.phase).toBe("answering");
    expect(state.error).toBeNull();
    expect(state.generation).toBe("done");
    expect(progress(state).total).toBe(2);
  });

  it("a failed session opens on its error, with the code it recorded", () => {
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({
            status: "failed",
            generation_json: {
              state: "failed", error: "QUIZ_V2_NOT_ENOUGH_ITEMS", retryable: false,
            },
          }),
          items: [],
          resume_position: null,
        },
      },
    ]);
    expect(state.phase).toBe("error");
    expect(state.error).toEqual({ code: "QUIZ_V2_NOT_ENOUGH_ITEMS", retryable: false });
  });

  it("a resume finds its place by position, which is not an index", () => {
    // Slot 1 was never written, so position 2 is the SECOND question.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({ status: "in_progress", generation_json: { state: "done" } }),
          items: [
            item("qi_0", { position: 0, responses: [{ round: "main", outcome: "correct" }] as never }),
            item("qi_2", { position: 2 }),
            item("qi_3", { position: 3 }),
          ],
          resume_position: 2,
        },
      },
    ]);
    expect(state.phase).toBe("answering");
    expect(currentItem(state)?.id).toBe("qi_2");
  });

  it("a resumed quiz with everything answered and more on the way waits", () => {
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({
            status: "in_progress", generation_json: { state: "running", wanted: 5 },
          }),
          items: [
            item("qi_0", { responses: [{ round: "main", outcome: "correct" }] as never }),
          ],
          resume_position: null,
        },
      },
    ]);
    expect(state.phase).toBe("building");
    expect(state.begun).toBe(true);
  });

  it("moving on skips a question that was already answered", () => {
    // After a reload the list is in the plan's order, and a question that
    // was written late was answered late.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({ status: "in_progress", generation_json: { state: "done" } }),
          items: [
            item("qi_0", { position: 0 }),
            item("qi_1", { position: 1, responses: [{ round: "main", outcome: "correct" }] as never }),
            item("qi_2", { position: 2 }),
          ],
          resume_position: 0,
        },
      },
      { type: "item/next" },
    ]);
    expect(currentItem(state)?.id).toBe("qi_2");
  });
});

describe("resume (§9.6)", () => {
  it("lands on the first unanswered item", () => {
    // Re-asking what they already answered would be a second attempt they
    // did not ask for.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: {
            id: "qs_1",
            entry: "builder",
            status: "in_progress",
            length: "quick",
            preset: "learn",
            types: ["mc"],
            stopwatch_on: true,
            elapsed_ms: 90_000,
            budget_ms: 1000,
          },
          items: [item("qi_1", { position: 0 }), item("qi_2", { position: 1 })],
          resume_position: 1,
        },
      },
    ]);
    expect(state.index).toBe(1);
  });

  it("goes straight back to the question, without starting it again", () => {
    // A session in progress has already been started: it is `begun` the
    // moment it is read, so the screen makes no second start.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: {
            id: "qs_1",
            entry: "hub",
            status: "in_progress",
            length: "quick",
            preset: "learn",
            types: ["mc"],
            stopwatch_on: true,
            elapsed_ms: 90_000,
            budget_ms: 1000,
          },
          items: [item("qi_1", { position: 0 }), item("qi_2", { position: 1 })],
          resume_position: 1,
        },
      },
    ]);
    expect(state.phase).toBe("answering");
  });

  it("treats an abandoned session as resumable, not as an ending", () => {
    // §9.6: Leave keeps the progress for seven days. The hub's resume card
    // is the only way back in, and it must not land on a dead screen.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: {
            id: "qs_1",
            entry: "hub",
            status: "abandoned",
            length: "quick",
            preset: "learn",
            types: ["mc"],
            stopwatch_on: true,
            elapsed_ms: 0,
            budget_ms: 1000,
          },
          items: [item("qi_1")],
          resume_position: 0,
        },
      },
    ]);
    expect(state.phase).toBe("answering");
  });

  it("a completed session opens on its summary", () => {
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: {
            id: "qs_1",
            entry: "builder",
            status: "completed",
            length: "quick",
            preset: "learn",
            types: ["mc"],
            stopwatch_on: true,
            elapsed_ms: 0,
            budget_ms: 1000,
          },
          items: [],
          resume_position: null,
        },
      },
    ]);
    expect(state.phase).toBe("summary");
  });
});

describe("what the session is about (step 13)", () => {
  const loaded = (over = {}) =>
    run([
      {
        type: "session/loaded",
        view: {
          session: {
            id: "qs_1",
            entry: "builder",
            status: "ready",
            length: "quick",
            preset: "learn",
            types: ["mc"],
            stopwatch_on: true,
            elapsed_ms: 0,
            budget_ms: 300_000,
          },
          items: [item("qi_1")],
          resume_position: 0,
          ...over,
        },
      },
    ] as QuizV2Event[]);

  it("keeps the session row, not just its id", () => {
    // The summary reads its totals off it, not off a hand-built stand-in.
    expect(loaded().session?.budget_ms).toBe(300_000);
  });

  it("remembers the concepts the quiz is about", () => {
    const state = loaded({
      concepts: [{ concept_id: "n1", name: "Recursion", mastery: 0.3 }],
    });
    expect(state.concepts).toEqual([{ concept_id: "n1", name: "Recursion", mastery: 0.3 }]);
  });

  it("copes with a server that does not send them", () => {
    expect(loaded().concepts).toEqual([]);
  });

  it("a built quiz that was never started opens on question 1", () => {
    // Built, not started (`ready`): the Study hub's Resume card and the
    // quiz history both link to one. There is nothing to confirm; it waits
    // only for the server to mark it started.
    const state = loaded();
    expect(state.phase).toBe("building");
    expect(state.begun).toBe(false);
    expect(state.index).toBe(0);
    const started = run([{ type: "session/start" }], state);
    expect(started.phase).toBe("answering");
    expect(started.begun).toBe(true);
    expect(currentItem(started)?.id).toBe("qi_1");
  });
});

describe("mastery across the session (§9.5)", () => {
  const graded = (conceptId: string, before: number, after: number) =>
    ({
      type: "answer/graded",
      result: result({
        mastery: {
          moved: true,
          concepts: [{ concept_id: conceptId, name: "Recursion", before, after }],
        },
      }),
    }) as QuizV2Event;

  it("keeps the reading a concept STARTED at", () => {
    // Taking the last answer's pair instead would show a student who
    // climbed 20% → 60% across three questions only the final 55% → 60%
    // step, and have them conclude the quiz barely moved them.
    const state = run([graded("n1", 0.2, 0.4), graded("n1", 0.4, 0.6)], answering());
    expect(state.mastery).toEqual([
      { concept_id: "n1", name: "Recursion", before: 0.2, after: 0.6 },
    ]);
  });

  it("keeps a row per concept", () => {
    const state = run([graded("n1", 0.2, 0.4), graded("n2", 0.5, 0.5)], answering());
    expect(state.mastery.map((m) => m.concept_id)).toEqual(["n1", "n2"]);
  });

  it("records nothing when an answer moved nothing", () => {
    // §8.2: `moved: false` is a rule, not a failure. A flat bar for a
    // concept the quiz never measured would be a claim we cannot make.
    const state = run(
      [{ type: "answer/graded", result: result({ mastery: { moved: false, concepts: [] } }) }],
      answering(),
    );
    expect(state.mastery).toEqual([]);
  });
});

describe("the wager (§9.2)", () => {
  it("is required before Check in the main round", () => {
    const state = answering();
    expect(needsWager(state)).toBe(true);
    expect(canCheck(state, true)).toBe(false);
  });

  it("unblocks Check once given", () => {
    const state = run([{ type: "answer/wager", wager: "certain" }], answering());
    expect(canCheck(state, true)).toBe(true);
  });

  it("is not asked for in the retry round", () => {
    // A stated confidence about a question they have already seen measures
    // their memory of the feedback.
    const state = run([{ type: "retry/items", items: [item("qi_9")] }], answering());
    expect(needsWager(state)).toBe(false);
    expect(canCheck(state, true)).toBe(true);
  });
});

describe("Check", () => {
  it("needs the type's own answered rule", () => {
    // Only the type's component knows whether three blanks of four is an
    // answer, so the machine takes it rather than guessing.
    const state = run([{ type: "answer/wager", wager: "fairly" }], answering());
    expect(canCheck(state, false)).toBe(false);
  });

  it("is not offered while the feedback card is up", () => {
    const state = run([{ type: "answer/graded", result: result() }], answering());
    expect(canCheck(state, true)).toBe(false);
  });
});

describe("hints (§9.2)", () => {
  it("are offered up to three", () => {
    let state = answering();
    for (let rung = 1; rung <= HINTS_PER_ITEM; rung += 1) {
      expect(canHint(state)).toBe(true);
      state = reduce(state, {
        type: "hint/received",
        hint: { rung, text: "…", withheld: false, help_floor: rung, skip_unlocked: false },
      });
    }
    expect(canHint(state)).toBe(false);
  });

  it("are idempotent per rung", () => {
    // Re-reading a hint is not more help than reading it carefully once.
    const hint = { rung: 2, text: "…", withheld: false, help_floor: 2, skip_unlocked: false };
    const state = run(
      [{ type: "hint/received", hint }, { type: "hint/received", hint }],
      answering(),
    );
    expect(state.hints).toHaveLength(1);
  });
});

describe("Skip (§9.2)", () => {
  const withHints = (n: number) => {
    let state = answering();
    for (let rung = 1; rung <= n; rung += 1) {
      state = reduce(state, {
        type: "hint/received",
        hint: { rung, text: "…", withheld: false, help_floor: rung, skip_unlocked: false },
      });
    }
    return state;
  };

  it("is locked before the third hint", () => {
    // A skip available from the start is a skip button.
    expect(canSkip(withHints(0))).toBe(false);
    expect(canSkip(withHints(2))).toBe(false);
  });

  it("unlocks at the third", () => {
    expect(canSkip(withHints(HINTS_PER_ITEM))).toBe(true);
  });

  it("is refused on an item that has already come back", () => {
    // A second skip would loop.
    const state = withHints(HINTS_PER_ITEM);
    const returning = { ...state, items: [item("qi_1", { is_returning: true }), item("qi_2")] };
    expect(canSkip(returning)).toBe(false);
    expect(offersSkip(returning)).toBe(false);
  });

  it("needs no hints when the student has chosen Skip anytime", () => {
    // Settings → Quiz → "Hints and skip" (handoff §6.5).
    expect(canSkip({ ...withHints(0), skipAnytime: true })).toBe(true);
  });

  it("reads that choice from the session", () => {
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({ status: "in_progress", generation_json: { state: "done" } }),
          items: [item("qi_1"), item("qi_2", { position: 1 })],
          resume_position: 0,
          prefs: { skip_anytime: true },
        },
      },
    ]);
    expect(state.skipAnytime).toBe(true);
    expect(canSkip(state)).toBe(true);
  });

  it("is not offered on the last question", () => {
    // "It comes back at the end" would be this question, now.
    const state = { ...withHints(HINTS_PER_ITEM), index: 2 };
    expect(offersSkip(state)).toBe(false);
    expect(canSkip(state)).toBe(false);
  });

  it("is not offered in the retry round", () => {
    const state = { ...withHints(HINTS_PER_ITEM), round: "retry" as const };
    expect(offersSkip(state)).toBe(false);
  });

  it("moves the question to the end, where it comes back", () => {
    // It used to be passed over and never asked again: the quiz ended with
    // it unanswered.
    const state = run([{ type: "item/skipped" }], withHints(HINTS_PER_ITEM));
    expect(state.items.map((i) => i.id)).toEqual(["qi_2", "qi_3", "qi_1"]);
    expect(currentItem(state)?.id).toBe("qi_2");
    expect(state.items[2].is_returning).toBe(true);
    expect(state.hints).toEqual([]);
  });

  it("asks the skipped question after the rest", () => {
    const answeredItem = (id: string) =>
      item(id, { responses: [{ round: "main", outcome: "correct" }] as never });
    const state = run([{ type: "item/skipped" }], withHints(HINTS_PER_ITEM));
    const later = run([{ type: "item/next" }], {
      ...state,
      items: [answeredItem("qi_2"), answeredItem("qi_3"), state.items[2]],
    });
    expect(later.phase).toBe("answering");
    expect(currentItem(later)?.id).toBe("qi_1");
    expect(currentItem(later)?.is_returning).toBe(true);
  });

  it("keeps a skipped question behind the ones still being written", () => {
    const state = run(
      [
        { type: "session/start" },
        { type: "item/skipped" },
        { type: "generation/items", items: [item("qi_0"), item("qi_1", { position: 1 }), item("qi_2", { position: 2 })] },
      ],
      { ...beingWritten([item("qi_0"), item("qi_1", { position: 1 })]), skipAnytime: true },
    );
    expect(state.items.map((i) => i.id)).toEqual(["qi_1", "qi_2", "qi_0"]);
    expect(currentItem(state)?.id).toBe("qi_1");
  });

  it("waits for the writer rather than handing a skipped question straight back", () => {
    // The only question so far was skipped, and more are coming.
    const waiting = run(
      [{ type: "session/start" }, { type: "item/skipped" }],
      { ...beingWritten([item("qi_0")]), skipAnytime: true },
    );
    expect(waiting.phase).toBe("building");

    const next = run(
      [{ type: "generation/items", items: [item("qi_0"), item("qi_1", { position: 1 })] }],
      waiting,
    );
    expect(next.phase).toBe("answering");
    expect(currentItem(next)?.id).toBe("qi_1");
  });

  it("and brings it back when the writer stops with nothing more", () => {
    const state = run(
      [{ type: "session/start" }, { type: "item/skipped" }, { type: "generation/done", short: true }],
      { ...beingWritten([item("qi_0")]), skipAnytime: true },
    );
    expect(state.phase).toBe("answering");
    expect(currentItem(state)?.id).toBe("qi_0");
  });
});

describe("Try again (§9.2)", () => {
  const afterAnswer = (over: Partial<QuizV2AnswerResult>) =>
    run([{ type: "answer/graded", result: result(over) }], answering());

  it("is offered after a wrong main-round answer", () => {
    expect(
      canTryAgain(afterAnswer({ outcome: "wrong", can_try_again: true })),
    ).toBe(true);
  });

  it("is not offered after a correct one", () => {
    expect(canTryAgain(afterAnswer({ outcome: "correct" }))).toBe(false);
  });

  it("is offered after a partly right one", () => {
    // Handoff §6.2: "Almost there · Attempt 1 of 2". The server holds back
    // which parts were right until the second attempt is in, so there is
    // nothing to resubmit against.
    expect(
      canTryAgain(afterAnswer({ outcome: "partial", can_try_again: true })),
    ).toBe(true);
  });

  it("is not offered when the server says no", () => {
    // The server's rule wins: it knows the stored attempts.
    expect(
      canTryAgain(afterAnswer({ outcome: "wrong", can_try_again: false })),
    ).toBe(false);
  });

  it("is gone after the second attempt", () => {
    const state = run(
      [{ type: "attempt/again" }, { type: "answer/graded", result: result({ outcome: "wrong", can_try_again: true }) }],
      afterAnswer({ outcome: "wrong", can_try_again: true }),
    );
    expect(state.attempt).toBe(MAX_ATTEMPTS);
    expect(canTryAgain(state)).toBe(false);
  });

  it("keeps the hints already served", () => {
    // They were served; pretending otherwise hands back a help floor the
    // student has spent.
    const hinted = reduce(answering(), {
      type: "hint/received",
      hint: { rung: 1, text: "…", withheld: false, help_floor: 1, skip_unlocked: false },
    });
    const state = run(
      [{ type: "answer/graded", result: result({ outcome: "wrong" }) }, { type: "attempt/again" }],
      hinted,
    );
    expect(state.hints).toHaveLength(1);
  });

  it("clears the draft so they answer again rather than resubmit", () => {
    const state = run(
      [
        { type: "answer/draft", value: { selected: [1] } },
        { type: "answer/graded", result: result({ outcome: "wrong" }) },
        { type: "attempt/again" },
      ],
      answering(),
    );
    expect(state.draft).toBeNull();
  });
});

describe("moving on", () => {
  it("resets everything that belongs to one question", () => {
    const state = run(
      [
        { type: "answer/draft", value: { selected: [0] } },
        { type: "answer/wager", wager: "certain" },
        {
          type: "hint/received",
          hint: { rung: 1, text: "…", withheld: false, help_floor: 1, skip_unlocked: false },
        },
        { type: "answer/graded", result: result() },
        { type: "item/next" },
      ],
      answering(),
    );
    expect(state.index).toBe(1);
    expect(state.phase).toBe("answering");
    expect(state).toMatchObject({
      draft: null,
      wager: null,
      hints: [],
      result: null,
      attempt: 1,
    });
  });

  it("the last item ends in the summary", () => {
    const state = run(
      [{ type: "item/next" }, { type: "item/next" }, { type: "item/next" }],
      answering(),
    );
    expect(state.phase).toBe("summary");
  });

  it("knows which item is last", () => {
    expect(isLastItem(answering())).toBe(false);
    expect(isLastItem(run([{ type: "item/next" }, { type: "item/next" }], answering()))).toBe(true);
  });
});

describe("the retry round (§9.3)", () => {
  const wrong = result({ outcome: "wrong" });
  /** The one-question quiz, answered wrong and continued past. */
  const missedOne = (from: QuizV2State = answering({ items: [item("qi_1")] })) =>
    run([{ type: "answer/graded", result: wrong }, { type: "item/next" }], from);

  it("replaces the items and starts at the first", () => {
    const state = run(
      [{ type: "item/next" }, { type: "retry/items", items: [item("qi_r1"), item("qi_r2")] }],
      answering(),
    );
    expect(state.phase).toBe("answering");
    expect(state.round).toBe("retry");
    expect(state.index).toBe(0);
    expect(currentItem(state)?.id).toBe("qi_r1");
  });

  it("follows a main round with a miss in it, with no screen in between", () => {
    // A live session's items carry no answers, so the miss is remembered
    // as it is graded. Without that the round was only ever reached by
    // reloading the page at the end of the quiz.
    const waiting = missedOne();
    expect(waiting.phase).toBe("retry-wait");
    expect(waiting.round).toBe("main");
    const state = run([{ type: "retry/items", items: [item("qi_r1")] }], waiting);
    expect(state.phase).toBe("answering");
    expect(state.round).toBe("retry");
    expect(currentItem(state)?.id).toBe("qi_r1");
  });

  it("says a retry follows as soon as the miss is final", () => {
    const state = run([{ type: "answer/graded", result: wrong }], answering());
    expect(retryFollows(state)).toBe(true);
    expect(retryFollows(answering())).toBe(false);
  });

  it("ends on the summary when nothing was missed", () => {
    const state = run(
      [{ type: "answer/graded", result: result() }, { type: "item/next" }],
      answering({ items: [item("qi_1")] }),
    );
    expect(state.phase).toBe("summary");
  });

  it("does not count a miss put right on the second attempt", () => {
    // The server reads the question's last answer; so does this.
    const state = run(
      [
        { type: "answer/graded", result: result({ outcome: "wrong", can_try_again: true }) },
        { type: "attempt/again" },
        { type: "answer/graded", result: result() },
        { type: "item/next" },
      ],
      answering({ items: [item("qi_1")] }),
    );
    expect(state.phase).toBe("summary");
  });

  it("ends on the summary when there is nothing to re-ask", () => {
    const state = run([{ type: "retry/items", items: [] }], missedOne());
    expect(state.phase).toBe("summary");
    expect(state.round).toBe("main");
  });

  it("ends on the summary after its last question, not on another round", () => {
    const state = run(
      [
        { type: "retry/items", items: [item("qi_r1")] },
        { type: "answer/graded", result: wrong },
        { type: "item/next" },
      ],
      missedOne(),
    );
    expect(state.phase).toBe("summary");
  });

  it("can be skipped from any of its questions", () => {
    const state = run(
      [{ type: "retry/items", items: [item("qi_r1"), item("qi_r2")] }, { type: "retry/skipped" }],
      missedOne(),
    );
    expect(state.phase).toBe("summary");
  });

  it("is asked for again by a session reloaded at the end of its main round", () => {
    // A loaded session's items DO carry their answers.
    const state = run([
      {
        type: "session/loaded",
        view: {
          session: sessionRow({ status: "in_progress" }),
          items: [
            item("qi_1", {
              responses: [{ round: "main", outcome: "wrong" }] as QuizV2Item["responses"],
            }),
          ],
          resume_position: null,
        },
      },
    ]);
    expect(state.phase).toBe("retry-wait");
  });
});

describe("§5.4 ungraded", () => {
  it("asks the student to self-assess", () => {
    const state = run(
      [{ type: "answer/graded", result: result({ outcome: "ungraded" }) }],
      answering(),
    );
    expect(needsSelfAssess(state)).toBe(true);
  });

  it("a graded answer needs no self-assessment", () => {
    const state = run([{ type: "answer/graded", result: result() }], answering());
    expect(needsSelfAssess(state)).toBe(false);
  });
});

describe("progress", () => {
  const three = [item("qi_1"), item("qi_2"), item("qi_3")];

  it("moves in a live session, where no item carries a stored response", () => {
    // It used to count stored responses, which only a loaded session has:
    // the bar never filled and every question was "Question 1".
    const state = { ...answering(), index: 1, items: three };
    expect(progress(state)).toEqual({ position: 1, done: 1, total: 3 });
  });

  it("counts the question once its verdict is final", () => {
    const state = run([{ type: "answer/graded", result: result() }], {
      ...answering(),
      index: 1,
      items: three,
    });
    expect(progress(state)).toEqual({ position: 1, done: 2, total: 3 });
  });

  it("does not count a first miss that may be tried again", () => {
    const state = run(
      [{ type: "answer/graded", result: result({ outcome: "wrong", can_try_again: true }) }],
      { ...answering(), index: 1, items: three },
    );
    expect(progress(state)).toEqual({ position: 1, done: 1, total: 3 });
  });

  it("resumes where the server says", () => {
    const state = { ...answering(), index: 2, items: three };
    expect(progress(state).done).toBe(2);
  });
});

describe("XP (§9.4)", () => {
  it("is shown when the flag is on", () => {
    const state = run([{ type: "answer/graded", result: result() }], answering());
    expect(showsXp(state)).toBe(true);
  });

  it("is hidden entirely when the flag is off", () => {
    // Not shown as zero, which would read as "you earned nothing".
    const state = run(
      [{ type: "answer/graded", result: result({ xp: { delta: 0, total: 0, enabled: false } }) }],
      answering(),
    );
    expect(showsXp(state)).toBe(false);
  });
});

describe("XP is announced once per question (handoff §6.1, §6.3)", () => {
  const first = result({
    outcome: "wrong",
    can_try_again: true,
    xp: { delta: -6, total: 94, enabled: true },
    mastery: { moved: true, concepts: [{ concept_id: "n1", name: "Meiosis", before: 0.52, after: 0.5 }] },
  });
  const second = result({
    outcome: "correct",
    xp: { delta: 10, total: 104, enabled: true },
    mastery: { moved: true, concepts: [{ concept_id: "n1", name: "Meiosis", before: 0.5, after: 0.58 }] },
  });

  it("a first attempt that can be tried again moves nothing on screen", () => {
    // "Attempt 1 wrong or partly right changes no XP."
    const state = run([{ type: "answer/graded", result: first }], answering());
    expect(state.result?.xp).toEqual({ delta: 0, total: 100, enabled: true });
    expect(state.held?.xp).toBe(-6);
  });

  it("the final attempt announces the whole question", () => {
    const state = run(
      [
        { type: "answer/graded", result: first },
        { type: "attempt/again" },
        { type: "answer/graded", result: second },
      ],
      answering(),
    );
    // -6 then +10: one number, and the total the server ended on.
    expect(state.result?.xp).toEqual({ delta: 4, total: 104, enabled: true });
    // From where the concept stood before the FIRST attempt.
    expect(state.result?.mastery.concepts[0]).toMatchObject({ before: 0.52, after: 0.58 });
    expect(state.held).toBeNull();
  });

  it("the header keeps the new total on the next question, with nothing floating", () => {
    // It used to fall back to the total the session opened with.
    const state = run(
      [{ type: "answer/graded", result: result({ xp: { delta: 10, total: 110, enabled: true } }) }, { type: "item/next" }],
      answering(),
    );
    expect(state.result).toBeNull();
    expect(state.xp).toEqual({ delta: 0, total: 110, enabled: true });
  });

  it("nothing is carried into the next question", () => {
    const state = run([{ type: "answer/graded", result: first }, { type: "item/skipped" }], answering());
    expect(state.held).toBeNull();
  });
});

describe("an unknown event", () => {
  it("leaves the state exactly as it was", () => {
    const state = answering();
    expect(reduce(state, { type: "nope" } as unknown as QuizV2Event)).toBe(state);
  });
});

describe("the end of a session", () => {
  const at = { ...initialState, sessionId: "qs_1", phase: "summary" as const };

  it("takes the server's rows, which carry every answer", () => {
    const session = { id: "qs_1", xp_delta: 8 } as never;
    const items = [{ id: "i0", position: 0, responses: [{ round: "main" }] }] as never;
    const next = reduce(at, { type: "session/finished", session, items });
    expect(next.finished).toBe(true);
    expect(next.session).toBe(session);
    expect(next.items).toBe(items);
  });

  it("keeps what it holds when the completion call failed", () => {
    const held = [{ id: "i0", position: 0 }] as never;
    const next = reduce({ ...at, items: held }, { type: "session/finished" });
    expect(next.finished).toBe(true);
    expect(next.items).toBe(held);
  });

  it("does not take an empty list for a quiz with no questions", () => {
    const held = [{ id: "i0", position: 0 }] as never;
    const next = reduce({ ...at, items: held }, { type: "session/finished", items: [] });
    expect(next.items).toBe(held);
  });
});

describe("one session in two tabs", () => {
  const view = (session: Record<string, unknown>, items: unknown[]) =>
    ({ session: { id: "qs_1", status: "in_progress", ...session }, items, resume_position: 0 }) as never;
  const ITEM = { id: "i0", position: 0, type: "short", payload: {}, responses: [] };

  it("reads the session's version when it is opened", () => {
    const next = reduce(initialState, { type: "session/loaded", view: view({ version: 4 }, [ITEM]) });
    expect(next.version).toBe(4);
  });

  it("moves to the version each answer and skip comes back with", () => {
    const at = { ...initialState, version: 4 };
    expect(reduce(at, { type: "session/version", version: 5 }).version).toBe(5);
    // A server that sent none leaves the number this tab holds.
    expect(reduce(at, { type: "session/version" }).version).toBe(4);
  });

  it("is stale once the server says the session moved on elsewhere", () => {
    expect(reduce(initialState, { type: "session/stale" }).stale).toBe(true);
  });

  it("leaves the state alone for an event it does not know", () => {
    expect(reduce(initialState, { type: "not/an-event" } as never)).toBe(initialState);
  });
});

describe("an answer half written when the page was last open", () => {
  const ITEMS = [
    { id: "i0", position: 0, type: "mc", payload: {}, responses: [{ round: "main", outcome: "correct" }] },
    { id: "i1", position: 1, type: "short", payload: {}, responses: [] },
  ];
  const open = (draft: unknown) =>
    reduce(initialState, {
      type: "session/loaded",
      view: {
        session: { id: "qs_1", status: "in_progress", draft },
        items: ITEMS,
        resume_position: 1,
      } as never,
    });

  it("is handed back on the question it was written to", () => {
    const next = open({ item_id: "i1", draft: { text: "Crossing over" }, wager: "fairly" });
    expect(next.index).toBe(1);
    expect(next.draft).toEqual({ text: "Crossing over" });
    expect(next.wager).toBe("fairly");
  });

  it("is not handed to another question", () => {
    const next = open({ item_id: "i0", draft: { text: "old" }, wager: "certain" });
    expect(next.draft).toBeNull();
    expect(next.wager).toBeNull();
  });

  it("is nothing when nothing was being written", () => {
    expect(open(null).draft).toBeNull();
  });
});
