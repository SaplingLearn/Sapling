/**
 * The quiz session's state machine (Phase 3 step 2; spec §9).
 *
 * A quiz is a sequence of small, strict rules — a wager before Check, one
 * Try again after a wrong answer, Skip only after three hints, the key only
 * after the answer — and every one of them is a rule about WHEN something is
 * allowed. Scattered across components they become a dozen `disabled={...}`
 * expressions that drift apart; here they are one reducer and one set of
 * selectors, and a component asks rather than decides.
 *
 * The machine owns no network and no timers. It takes events and returns the
 * next state, so every rule below is testable without rendering anything.
 *
 * **Nothing here knows whether an answer is correct.** The verdict arrives
 * from the server as an event; the machine stores it. A client that could
 * compute the answer would be a client that could reveal it.
 */

import type {
  QuizV2AnswerResult,
  QuizV2GenerationFrame,
  QuizV2Hint,
  QuizV2Item,
  QuizV2MasteryChange,
  QuizV2Session,
  QuizV2SessionConcept,
  QuizV2Xp,
  QuizV2SessionView,
  QuizV2Wager,
} from "./types";

/** Where the student is (§9.1). */
export type QuizV2Phase =
  | "loading"
  /** "Building your quiz": the next question does not exist yet, or the
   *  quiz is built and has not been started yet. It ends by itself: a quiz
   *  starts as soon as it has a first question, with no screen to confirm
   *  it on (owner decision, 2026-12-08). */
  | "building"
  | "answering"
  | "feedback"
  /** §9.3: the main round ended with something missed, and the retry
   *  round's questions have been asked for. It ends by itself too: the
   *  retry questions follow, or the summary when there are none. */
  | "retry-wait"
  | "summary"
  | "error";

/** §9.2: Skip unlocks after all three. */
export const HINTS_PER_ITEM = 3;
/** §9.2: Try again is one extra attempt. */
export const MAX_ATTEMPTS = 2;

export interface QuizV2State {
  phase: QuizV2Phase;
  sessionId: string | null;
  /** The session row itself, once one has been loaded. The summary reads
   *  its totals, and would otherwise have to be handed a hand-built
   *  stand-in. */
  session: QuizV2Session | null;
  items: QuizV2Item[];
  /** Index into `items`, not an item id: the retry round re-orders them. */
  index: number;
  round: "main" | "retry";
  attempt: number;
  /** The student's in-progress answer for the current item. `null` until
   *  they touch it, which is how "answered" is told from "answered with an
   *  empty value". */
  draft: Record<string, unknown> | null;
  wager: QuizV2Wager | null;
  hints: QuizV2Hint[];
  /** The last graded result, shown on the feedback card. */
  result: QuizV2AnswerResult | null;
  /** What this question's FIRST attempt moved, when a second is coming
   *  (handoff §6.1: "attempt 1 wrong or partly right changes no XP"). The
   *  evidence was real and the server has counted it; it is just not
   *  announced until the question has its final verdict, and then as one
   *  number for the whole question. */
  held: { xp: number; before: Record<string, number> } | null;
  /** Settings → Quiz → "Skip anytime" (handoff §6.5): Skip needs no hints
   *  first. The server enforces the same setting. */
  skipAnytime: boolean;
  /** What the session asks about, named. */
  concepts: QuizV2SessionConcept[];
  /** §6.3's running total for the header star, seeded by the session read
   *  and then owned by each graded answer. Kept beside `result` rather
   *  than inside it so the star survives moving to the next question,
   *  which clears the result. */
  xp: QuizV2Xp | null;
  /** What the session MOVED, accumulated answer by answer: `before` is the
   *  first reading we were given for a concept and `after` the latest, so
   *  the summary's meters span the whole session rather than the last
   *  question. The server sends both on every graded answer (§8.2); the
   *  client only remembers them. */
  mastery: QuizV2MasteryChange[];
  /** A main-round question of THIS sitting ended wrong, so a retry round
   *  follows the main one (§9.3). Kept because a live session's items do
   *  not carry their answers; a loaded session's do, and `missedAny` reads
   *  both. */
  missed: boolean;
  /** Whether the questions are still being written (handoff §10.3). A
   *  session is created first and its questions arrive one at a time, so
   *  `items` grows while this is `running`. Null before any session. */
  generation: "running" | "done" | null;
  /** How many questions the plan asked for. The count a student is shown
   *  until generation is over, because `items.length` is still climbing. */
  wanted: number;
  /** The session has been started: the quiz is the student's. A
   *  generation that fails after this only ends early. */
  begun: boolean;
  /** The server has answered the session's completion (or failed to). The
   *  summary waits for it: the answers of this sitting are recorded on the
   *  server, and the retry round's are recorded against other rows, so
   *  until then the screen holds questions with no answers on them. */
  finished: boolean;
  /** The session's `version` as this tab last saw it (§3.6). Null until a
   *  session is read; sent with every answer and skip. */
  version: number | null;
  /** The server refused a write because the session has moved on in
   *  another tab. Nothing more can be answered here: reload. */
  stale: boolean;
  /** §6.1's four steps, for the loading screen. */
  step: string | null;
  stepDetail: string | null;
  tips: string[];
  error: { code: string; retryable: boolean } | null;
  /** Set when the session was served short (§11), so the client can say
   *  "we could only build 9 of 12" rather than letting a student wonder. */
  short: boolean;
}

export const initialState: QuizV2State = {
  phase: "loading",
  sessionId: null,
  session: null,
  items: [],
  concepts: [],
  xp: null,
  mastery: [],
  missed: false,
  generation: null,
  wanted: 0,
  begun: false,
  finished: false,
  version: null,
  stale: false,
  index: 0,
  round: "main",
  attempt: 1,
  draft: null,
  wager: null,
  hints: [],
  result: null,
  held: null,
  skipAnytime: false,
  step: null,
  stepDetail: null,
  tips: [],
  error: null,
  short: false,
};

export type QuizV2Event =
  | { type: "generation/step"; step: string; detail: string }
  | { type: "generation/tip"; text: string }
  /** The questions that exist so far, as `GET /sessions/{id}/items` lists
   *  them. Sent each time the stream says another one is ready. */
  | { type: "generation/items"; items: QuizV2Item[] }
  | { type: "generation/done"; short: boolean }
  | { type: "generation/error"; code: string; retryable: boolean }
  | { type: "session/loaded"; view: QuizV2SessionView }
  /** The server has marked the session started. */
  | { type: "session/start" }
  | { type: "answer/draft"; value: Record<string, unknown> }
  | { type: "answer/wager"; wager: QuizV2Wager }
  | { type: "answer/graded"; result: QuizV2AnswerResult }
  | { type: "hint/received"; hint: QuizV2Hint }
  | { type: "item/next" }
  | { type: "item/skipped" }
  | { type: "attempt/again" }
  /** §9.3: the retry round's questions, as the server chose them. With
   *  none, the quiz is over. */
  | { type: "retry/items"; items: QuizV2Item[] }
  /** "Skip to results", during the retry round. */
  | { type: "retry/skipped" }
  | { type: "session/complete" }
  /** A write was answered with the session's new `version`. */
  | { type: "session/version"; version?: number }
  /** A write was refused: the session is open, and ahead, in another tab. */
  | { type: "session/stale" }
  /** The completion call is back. With no payload it failed, and the
   *  summary is drawn from what this screen holds. */
  | { type: "session/finished"; session?: QuizV2Session; items?: QuizV2Item[] };

/** A fresh item's worth of per-item state. Collected here so "what resets
 *  between questions" is one list rather than four assignments that drift.
 *
 *  A function, not a frozen literal: each reset needs its OWN `hints` array,
 *  and a shared one would have every question appending to the same list.
 */
/** The statuses a session has once the student has started on it.
 *  `abandoned` is one of them: it is resumable (§9.6), so it is a session
 *  to walk back into, not an ending and not a quiz to confirm again. */
const BEGUN: readonly string[] = ["in_progress", "retry", "abandoned"];

/** Has this item been answered? Only a LOADED session's items carry their
 *  responses; a question answered in this sitting is behind `index`. */
const answered = (item: QuizV2Item): boolean => (item.responses ?? []).length > 0;

/** The first question at or after `from` that has not been answered, or
 *  `items.length` when there is none. */
function nextUnanswered(items: readonly QuizV2Item[], from: number): number {
  for (let i = Math.max(0, from); i < items.length; i += 1) {
    if (!answered(items[i])) return i;
  }
  return items.length;
}

/** What a session row says about its own generation. */
function generationOf(session: QuizV2Session): "running" | "done" {
  const state = (session.generation_json as { state?: unknown } | undefined)?.state;
  if (state === "running") return "running";
  if (state === undefined && session.status === "generating") return "running";
  return "done";
}

/** How many questions the plan asked for, wherever that is written. */
function wantedOf(session: QuizV2Session, items: readonly QuizV2Item[]): number {
  const told = (session.generation_json as { wanted?: unknown } | undefined)?.wanted;
  if (typeof told === "number" && told > 0) return told;
  return session.plan?.slots?.length ?? items.length;
}

/**
 * Did the main round miss anything?
 *
 * Read off the ANSWERS rather than a counter, because a counter is a second
 * place for the truth to live: an item answered twice, or one whose retry
 * was graded, would have to remember to leave it alone. Only a LOADED
 * session's items carry their answers, though, so the ones given in this
 * sitting are remembered as they are graded (`state.missed`): without that
 * a session played straight through never reached its retry round.
 */
function missedAny(state: QuizV2State): boolean {
  return state.missed || state.items.some((item) =>
    (item.responses ?? []).some((r) => r.round === "main" && r.outcome === "wrong"),
  );
}

/**
 * Where the last question leads.
 *
 * §9.3: the main round's end is not the quiz's end when something was
 * missed — the retry questions follow, once the server has said which.
 * Only the MAIN round earns one; a retry of a retry is not a round.
 */
function endOfRound(state: QuizV2State): QuizV2Phase {
  return state.round === "main" && missedAny(state) ? "retry-wait" : "summary";
}

/** A session view's concept list, or none. Here rather than inline in the
 *  reducer: `reduce` is one branch from the complexity ceiling, and the
 *  ratchet is right that a switch this long should not grow new ones. */
const conceptsOf = (view: QuizV2SessionView): QuizV2SessionConcept[] =>
  view.concepts ?? [];

/** The session's XP total, or none — §6.3's starting value for the header
 *  star. Out here for the same reason as `conceptsOf`: inline, its `??`
 *  was the one branch that pushed `reduce` over the ratchet. */
const xpOf = (view: QuizV2SessionView): QuizV2Xp | null => view.xp ?? null;

/**
 * What an SSE generation frame means to the machine (§6.1).
 *
 * `question_ready` and `ready` map to nothing, because neither is a state
 * change on its own: each is the server saying something exists, and what
 * happens next is a fetch the caller has to make. Keeping that asymmetry
 * here rather than in the screen means the three frames that ARE plain
 * events stay one lookup.
 */
export function frameEvent(frame: QuizV2GenerationFrame): QuizV2Event | null {
  if (frame.event === "status") {
    return { type: "generation/step", step: frame.step ?? "", detail: frame.detail ?? "" };
  }
  if (frame.event === "tip") {
    return frame.text ? { type: "generation/tip", text: frame.text } : null;
  }
  if (frame.event === "error") {
    return {
      type: "generation/error",
      code: frame.code ?? "QUIZ_V2_GENERATION_FAILED",
      retryable: Boolean(frame.retryable),
    };
  }
  return null;
}

/**
 * The session's mastery movement, one answer at a time.
 *
 * A concept keeps the `before` it was FIRST seen with. Taking the latest
 * answer's pair instead would make a three-question concept report only its
 * last question's movement, so a student who climbed from 20% to 60% across
 * the session would be shown the final 55% → 60% step and conclude the
 * quiz barely moved them.
 */
export function mergeMastery(
  known: QuizV2MasteryChange[],
  result: QuizV2AnswerResult,
): QuizV2MasteryChange[] {
  const incoming = result.mastery?.concepts;
  if (!incoming?.length) return known;
  const out = known.slice();
  for (const change of incoming) {
    const at = out.findIndex((m) => m.concept_id === change.concept_id);
    if (at < 0) out.push({ ...change });
    else out[at] = { ...out[at], name: change.name, after: change.after };
  }
  return out;
}

const freshItem = (): Pick<
  QuizV2State,
  "draft" | "wager" | "hints" | "result" | "attempt" | "held"
> => ({
  draft: null,
  wager: null,
  hints: [],
  result: null,
  attempt: 1,
  held: null,
});

/**
 * A graded answer (handoff §6.1, §6.3).
 *
 * A first attempt that can be tried again is not the question's verdict
 * yet, so what it moved is HELD: the header's total stays where it was and
 * nothing floats. The final attempt then announces the question as a
 * whole — both attempts' XP in one number, and the concept's mastery from
 * where it stood before the first.
 */
function graded(state: QuizV2State, result: QuizV2AnswerResult): QuizV2State {
  const base = {
    ...state,
    phase: "feedback" as const,
    mastery: mergeMastery(state.mastery, result),
    version: result.version ?? state.version,
    // The question's FINAL answer is what the server reads (§9.3): a miss
    // put right on the second attempt is not one.
    missed: state.missed || (
      state.round === "main" && !result.can_try_again && result.outcome === "wrong"
    ),
  };
  if (result.can_try_again) {
    const before = { ...(state.held?.before ?? {}) };
    for (const change of result.mastery?.concepts ?? []) {
      if (!(change.concept_id in before)) before[change.concept_id] = change.before;
    }
    return {
      ...base,
      held: { xp: (state.held?.xp ?? 0) + result.xp.delta, before },
      result: {
        ...result,
        xp: { ...result.xp, delta: 0, total: result.xp.total - result.xp.delta },
      },
    };
  }
  const held = state.held;
  const whole: QuizV2AnswerResult = held
    ? {
        ...result,
        xp: { ...result.xp, delta: result.xp.delta + held.xp },
        mastery: {
          ...result.mastery,
          concepts: result.mastery.concepts.map((change) => ({
            ...change,
            before: held.before[change.concept_id] ?? change.before,
          })),
        },
      }
    : result;
  // The header's star keeps the new total after this card is gone. Without
  // a delta: the float belongs to the answer, not to the next question.
  return { ...base, held: null, result: whole, xp: { ...whole.xp, delta: 0 } };
}

/**
 * Put the student on the next question that needs an answer, looking from
 * `from`, or on whatever follows the last one.
 */
function settle(state: QuizV2State, from: number): QuizV2State {
  // Past anything already answered: a resumed session's questions are in
  // the plan's order, and the ones written late were answered late.
  const next = nextUnanswered(state.items, from);
  const item = state.items[next];
  const writing = state.round === "main" && state.generation === "running";
  // While questions are still being written the student waits for the next
  // one rather than finishing. So does a question they skipped: it comes
  // back at the END (§6.5), and the end has not been written yet.
  if (writing && (!item || item.is_returning)) {
    return { ...state, phase: "building", index: next, ...freshItem() };
  }
  if (item) return { ...state, phase: "answering", index: next, ...freshItem() };
  return { ...state, phase: endOfRound(state), ...freshItem() };
}

/**
 * Skip (handoff §6.5): the question moves to the end and comes back once,
 * tagged "Returning".
 *
 * Moved in the list, not just passed over: `settle` only looks forward, so
 * a question left where it was would never be asked again and the quiz
 * would end with it unanswered.
 */
function skipped(state: QuizV2State): QuizV2State {
  const item = state.items[state.index];
  if (!item) return state;
  const last = state.items.reduce((max, each) => Math.max(max, each.position), 0);
  const items = [
    ...state.items.slice(0, state.index),
    ...state.items.slice(state.index + 1),
    { ...item, is_returning: true, position: last + 1 },
  ];
  // The index stays: the next question has slid into this place.
  return settle({ ...state, items }, state.index);
}

/** How many questions at the end of the list are skipped ones waiting to
 *  come back, not counting any the student is already on. */
function returningTail(state: QuizV2State): number {
  const floor = state.phase === "building" ? state.index : state.index + 1;
  let count = 0;
  for (let i = state.items.length - 1; i >= floor; i -= 1) {
    const item = state.items[i];
    if (!item.is_returning || answered(item)) break;
    count += 1;
  }
  return count;
}

/**
 * Where a loaded session puts the student (§9.1, §9.6; handoff §10.3).
 *
 * A session that has not been started waits on "Building your quiz" for
 * its first question and its start, which the screen makes without being
 * asked: a built quiz opens on question 1. One the student is partway
 * through goes straight back to the first question they have not answered.
 */
/**
 * The answer that was being written when the page was last open (§9.2).
 *
 * Only for the question it was written to, and only while that question
 * is still to be answered: a draft for a question the student has since
 * answered, or for another question, is not theirs to be handed back.
 */
function restored(
  session: QuizV2Session,
  item: QuizV2Item | undefined,
): Pick<QuizV2State, "draft" | "wager"> | Record<string, never> {
  const kept = session.draft;
  if (!kept || !item || kept.item_id !== item.id || answered(item)) return {};
  return { draft: kept.draft, wager: kept.wager ?? null };
}

function loaded(state: QuizV2State, view: QuizV2SessionView): QuizV2State {
  const { session, items } = view;
  const generation = generationOf(session);
  const begun = BEGUN.includes(session.status);
  // §9.6: a resume lands on the first unanswered item, not at the start —
  // re-asking what they already answered would be a second attempt they
  // did not ask for. Found by position, which is not an index: a slot
  // nothing was written for leaves a gap in the numbers.
  const at = view.resume_position == null
    ? items.length
    : items.findIndex((item) => item.position === view.resume_position);
  const index = at < 0 ? nextUnanswered(items, 0) : at;
  const next: QuizV2State = {
    ...state,
    sessionId: session.id,
    session,
    items,
    concepts: conceptsOf(view),
    xp: xpOf(view),
    skipAnytime: view.prefs?.skip_anytime === true,
    generation,
    wanted: wantedOf(session, items),
    begun,
    index,
    version: session.version ?? null,
    ...freshItem(),
  };
  if (session.status === "completed") return { ...next, phase: "summary" };
  if (session.status === "failed") {
    const told = (session.generation_json as { error?: unknown; retryable?: unknown } | undefined);
    return {
      ...next,
      phase: "error",
      error: {
        code: typeof told?.error === "string" ? told.error : "QUIZ_V2_GENERATION_FAILED",
        retryable: told?.retryable === true,
      },
    };
  }
  if (!begun) return { ...next, index: 0, phase: "building" };
  const opened = settle(next, index);
  // Last, onto the question the session opens on: `settle` gives every
  // question a clean slate, and this is the one that had something on it.
  return opened.phase === "answering"
    ? { ...opened, ...restored(session, opened.items[opened.index]) }
    : opened;
}

/**
 * Take the questions that exist now (handoff §10.3).
 *
 * The ones already here KEEP THEIR PLACE and the new ones go after them.
 * Questions are written a batch at a time and a later slot can be ready
 * before an earlier one; sorting by position would slide a new question in
 * under the student, and the one they are answering would change.
 */
function withItems(state: QuizV2State, incoming: readonly QuizV2Item[]): QuizV2State {
  if (state.round !== "main") return state;
  const known = new Set(state.items.map((item) => item.id));
  const fresh = incoming
    .filter((item) => !known.has(item.id))
    .sort((a, b) => a.position - b.position);
  if (fresh.length === 0) return state;
  // Ahead of any skipped question that is waiting to come back: "at the
  // end" means after the questions still being written, too.
  const split = state.items.length - returningTail(state);
  const next = {
    ...state,
    items: [...state.items.slice(0, split), ...fresh, ...state.items.slice(split)],
  };
  // Someone was waiting for exactly this.
  if (next.phase === "building" && next.begun) return settle(next, next.index);
  return next;
}

/** The writing failed. What that means depends on whether the student has
 *  started. */
function generationFailed(state: QuizV2State, code: string, retryable: boolean): QuizV2State {
  // A student already in the quiz keeps it: the questions they have are
  // real, so a failure now means "no more are coming".
  if (state.begun) return generationOver({ ...state, short: true });
  return { ...state, phase: "error", generation: "done", error: { code, retryable } };
}

/** The writer has stopped. Anyone waiting on it stops waiting. */
function generationOver(state: QuizV2State): QuizV2State {
  const next: QuizV2State = { ...state, generation: "done" };
  // Nothing more is coming, so a skipped question's turn is now, and with
  // none left the round is over.
  if (next.phase === "building" && next.begun) return settle(next, next.index);
  return next;
}

/** The events about the session as a whole and not the question on it:
 *  the retry round's questions, the session's end, and what another tab
 *  has done to it. Out of `reduce` so that stays one readable switch. */
function ending(
  state: QuizV2State,
  event: Extract<QuizV2Event, {
    type:
      | "retry/items" | "retry/skipped"
      | "session/complete" | "session/finished"
      | "session/version" | "session/stale";
  }>,
): QuizV2State {
  switch (event.type) {
    case "session/version":
      return { ...state, version: event.version ?? state.version };

    case "session/stale":
      return { ...state, stale: true };

    case "retry/skipped":
      return { ...state, phase: "summary" };

    case "retry/items":
      // Nothing to re-ask is a real answer (no new version of a missed
      // question exists, or the request failed): the quiz is over.
      if (event.items.length === 0) return { ...state, phase: "summary" };
      return {
        ...state,
        phase: "answering",
        round: "retry",
        items: event.items,
        index: 0,
        ...freshItem(),
      };

    case "session/complete":
      return { ...state, phase: "summary" };

    case "session/finished":
      return {
        ...state,
        finished: true,
        session: event.session ?? state.session,
        // The server's rows carry every answer, both rounds, on the
        // question it was about. An empty list is a failed read, not a
        // quiz with no questions.
        items: event.items?.length ? event.items : state.items,
      };

    default:
      // An event this build does not know leaves the state as it is.
      return state;
  }
}

export function reduce(state: QuizV2State, event: QuizV2Event): QuizV2State {
  switch (event.type) {
    case "generation/step":
      return { ...state, step: event.step, stepDetail: event.detail };

    case "generation/tip":
      return { ...state, tips: [...state.tips, event.text] };

    case "generation/items":
      return withItems(state, event.items);

    case "generation/done":
      return generationOver({ ...state, short: event.short });

    case "generation/error":
      return generationFailed(state, event.code, event.retryable);

    case "session/loaded":
      return loaded(state, event.view);

    case "session/start":
      return { ...state, phase: "answering", begun: true, ...freshItem() };

    case "answer/draft":
      return { ...state, draft: event.value };

    case "answer/wager":
      return { ...state, wager: event.wager };

    case "answer/graded":
      return graded(state, event.result);

    case "hint/received":
      // Idempotent per rung (§9.2): asking for H2 twice is one help event,
      // because a student who re-read a hint has not taken more help than
      // one who read it carefully the first time.
      return state.hints.some((h) => h.rung === event.hint.rung)
        ? state
        : { ...state, hints: [...state.hints, event.hint] };

    case "attempt/again":
      // Try again keeps the hints: they were already served, and pretending
      // otherwise would hand back a help floor the student has spent.
      return {
        ...state,
        phase: "answering",
        attempt: state.attempt + 1,
        draft: null,
        result: null,
      };

    case "item/next":
      return settle(state, state.index + 1);

    case "item/skipped":
      return skipped(state);

    default:
      // Everything about the session as a whole (`ending`). The compiler
      // holds this to exactly the events not named above.
      return ending(state, event);
  }
}

// ── selectors: what the screen is allowed to offer ──────────────────────────
//
// Every one of these is a rule from §9.2. A component asks; it does not
// decide. The alternative is a dozen `disabled={...}` expressions that start
// out agreeing and stop agreeing the first time one of them is edited.

export const currentItem = (state: QuizV2State): QuizV2Item | null =>
  state.items[state.index] ?? null;

/** §9.2: the wager is required before Check in the main round, and is not
 *  asked for in retry — a stated confidence about a question they have
 *  already seen measures their memory of the feedback. */
export const needsWager = (state: QuizV2State): boolean =>
  state.round === "main" && state.wager === null;

/** Whether the wager can still be set or changed: the main round, before
 *  Check, and before a hint has fixed it at "unsure" (the simulation's
 *  `mode !== "retry" && phase === "answer" && hints === 0`, :1001). */
export const canWagerNow = (state: QuizV2State): boolean =>
  state.round === "main" && state.phase === "answering" && state.hints.length === 0;

/**
 * Whether Check is allowed.
 *
 * `answered` is the per-type rule (§4) and is supplied by the type's own
 * component, because only it knows whether three blanks of four is an
 * answer. The machine owns the rest: a wager in the main round, and not
 * being mid-feedback already.
 */
export const canCheck = (state: QuizV2State, answered: boolean): boolean =>
  state.phase === "answering" && answered && !needsWager(state);

export const hintsTaken = (state: QuizV2State): number => state.hints.length;

export const canHint = (state: QuizV2State): boolean =>
  state.phase === "answering" && state.hints.length < HINTS_PER_ITEM;

/**
 * Whether this question HAS a Skip at all (handoff §6.5).
 *
 * Not in the retry round, not on a question that has already come back
 * once (a second skip would loop), and not on the last question of the
 * main round: "it comes back at the end" is this question, now.
 */
export const offersSkip = (state: QuizV2State): boolean =>
  state.round === "main" && !currentItem(state)?.is_returning && !isLastItem(state);

/** §9.2: a skip available from the start is a skip button; a skip after
 *  three hints is a way out. "Skip anytime" is the student's own setting
 *  that removes the lock. */
export const canSkip = (state: QuizV2State): boolean =>
  state.phase === "answering" &&
  offersSkip(state) &&
  (state.skipAnytime || state.hints.length >= HINTS_PER_ITEM);

/** Handoff §6.2: once, after a wrong or partly right main-round answer.
 *  The server says so, and holds the answer back until the second attempt
 *  is in, so there is nothing on screen to resubmit against. */
export const canTryAgain = (state: QuizV2State): boolean =>
  state.phase === "feedback" &&
  state.round === "main" &&
  state.attempt < MAX_ATTEMPTS &&
  state.result?.can_try_again === true;

/** §5.4: the self-assess card replaces the verdict when we could not check
 *  it. "I got it" is stored for the score and is never evidence. */
export const needsSelfAssess = (state: QuizV2State): boolean =>
  state.phase === "feedback" && state.result?.outcome === "ungraded";

/** §9.3: the main round's end will not be the quiz's end, because
 *  something in it was missed. The last question then says "Continue". */
export const retryFollows = (state: QuizV2State): boolean =>
  state.round === "main" && missedAny(state);

export const isLastItem = (state: QuizV2State): boolean =>
  !(state.round === "main" && state.generation === "running") &&
  nextUnanswered(state.items, state.index + 1) >= state.items.length;

/** What the progress bar reads. Counts ANSWERED items rather than the
 *  index, so a skipped item that will return does not look finished. */
/**
 * Where the student is, as the simulation counts it
 * (`Quiz Simulation.dc.html`:1349, :1391-1392, :1492).
 *
 * `position` is the question they are ON; `done` is how many are behind
 * them, which is the position plus this one once its verdict is final (a
 * first miss with Try again on offer is not final).
 *
 * It used to count the items that carried a stored response. Those only
 * arrive when a session is loaded, so in a live session the count never
 * moved: the bar stayed empty, the label read "Question 1" on every
 * question, and the last question never said Finish.
 */
export const progress = (
  state: QuizV2State,
): { position: number; done: number; total: number } => {
  // While questions are still being written the quiz is as long as its
  // plan, not as long as what has arrived: "Question 2 of 3" turning into
  // "of 12" as the student watched would be the count lying twice.
  const total = state.round === "main" && state.generation === "running"
    ? Math.max(state.wanted, state.items.length)
    : state.items.length;
  const position = Math.min(state.index, Math.max(0, total - 1));
  const marked = state.phase === "feedback" && state.result != null && !state.result.can_try_again;
  return { position, done: Math.min(total, state.index + (marked ? 1 : 0)), total };
};

/** §9.4: the XP chip is hidden entirely when the flag is off — not shown as
 *  zero, which would read as "you earned nothing". */
export const showsXp = (state: QuizV2State): boolean =>
  state.result?.xp?.enabled === true;
