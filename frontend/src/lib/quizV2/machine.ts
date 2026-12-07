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
  | "preview"
  | "answering"
  | "feedback"
  | "retry-intro"
  | "summary"
  | "error";

/** §9.2: Skip unlocks after all three. */
export const HINTS_PER_ITEM = 3;
/** §9.2: Try again is one extra attempt. */
export const MAX_ATTEMPTS = 2;

export interface QuizV2State {
  phase: QuizV2Phase;
  sessionId: string | null;
  /** The session row itself, once one has been loaded. The preview reads
   *  its `budget_ms` and the summary its totals, and both would otherwise
   *  have to be handed a hand-built stand-in. */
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
  /** What the session asks about, named: the preview's focus list. */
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
  /** §9.3's round, once the main one is over: how many isomorphs the
   *  server found and how many concepts went to the review queue. Null
   *  until it has been asked for. */
  retry: { items: QuizV2Item[]; savedToReview: number } | null;
  /** §6.1's four steps, for the loading screen. */
  step: string | null;
  stepDetail: string | null;
  tips: string[];
  error: { code: string; retryable: boolean } | null;
  /** Set when the session was served short (§11), so the client can say
   *  "we could only build 9 of 12" rather than letting a student wonder. */
  short: boolean;
  elapsedMs: number;
  perItemMs: Record<string, number>;
}

export const initialState: QuizV2State = {
  phase: "loading",
  sessionId: null,
  session: null,
  items: [],
  concepts: [],
  xp: null,
  mastery: [],
  retry: null,
  index: 0,
  round: "main",
  attempt: 1,
  draft: null,
  wager: null,
  hints: [],
  result: null,
  step: null,
  stepDetail: null,
  tips: [],
  error: null,
  short: false,
  elapsedMs: 0,
  perItemMs: {},
};

export type QuizV2Event =
  | { type: "generation/step"; step: string; detail: string }
  | { type: "generation/tip"; text: string }
  | { type: "generation/ready"; sessionId: string; short: boolean }
  | { type: "generation/error"; code: string; retryable: boolean }
  | { type: "session/loaded"; view: QuizV2SessionView }
  | { type: "session/start" }
  | { type: "answer/draft"; value: Record<string, unknown> }
  | { type: "answer/wager"; wager: QuizV2Wager }
  | { type: "answer/graded"; result: QuizV2AnswerResult }
  | { type: "hint/received"; hint: QuizV2Hint }
  | { type: "item/next" }
  | { type: "item/skipped" }
  | { type: "attempt/again" }
  | { type: "retry/offered"; items: QuizV2Item[]; savedToReview: number }
  | { type: "retry/start"; items: QuizV2Item[] }
  | { type: "retry/skipped" }
  | { type: "session/complete" }
  | { type: "stopwatch/tick"; elapsedMs: number; itemMs?: number };

/** A fresh item's worth of per-item state. Collected here so "what resets
 *  between questions" is one list rather than four assignments that drift.
 *
 *  A function, not a frozen literal: each reset needs its OWN `hints` array,
 *  and a shared one would have every question appending to the same list.
 */
/**
 * Where a loaded session puts the student (§9.1, §9.6).
 *
 * `ready` is a quiz that was built and never begun, so it stops at the
 * preview to be confirmed. Anything further along has already started its
 * clock — re-confirming it would be asking a student to agree to a quiz
 * they are halfway through — so a resume goes straight back to the
 * question it left off at.
 */
function phaseFor(status: string): QuizV2Phase {
  if (status === "completed") return "summary";
  if (status === "ready") return "preview";
  return "answering";
}

/**
 * Did the main round miss anything?
 *
 * Read off the ANSWERS rather than a counter, because a counter is a second
 * place for the truth to live: an item answered twice, or one whose retry
 * was graded, would have to remember to leave it alone.
 */
function missedAny(state: QuizV2State): boolean {
  return state.items.some((item) =>
    (item.responses ?? []).some((r) => r.round === "main" && r.outcome === "wrong"),
  );
}

/**
 * Where the last question leads.
 *
 * §9.3: the main round's end is not the quiz's end when something was
 * missed — the retry intro comes first. Only the MAIN round earns one; a
 * retry of a retry is not a round.
 */
function endOfRound(state: QuizV2State): QuizV2Phase {
  return state.round === "main" && missedAny(state) ? "retry-intro" : "summary";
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
 * `ready` maps to nothing, because it is not a state change on its own: it
 * is the server saying the session exists, and what happens next is a fetch
 * the caller has to make. Keeping that asymmetry here rather than in the
 * screen means the three frames that ARE plain events stay one lookup.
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
  "draft" | "wager" | "hints" | "result" | "attempt"
> => ({
  draft: null,
  wager: null,
  hints: [],
  result: null,
  attempt: 1,
});

export function reduce(state: QuizV2State, event: QuizV2Event): QuizV2State {
  switch (event.type) {
    case "generation/step":
      return { ...state, step: event.step, stepDetail: event.detail };

    case "generation/tip":
      return { ...state, tips: [...state.tips, event.text] };

    case "generation/ready":
      return { ...state, sessionId: event.sessionId, short: event.short };

    case "generation/error":
      return {
        ...state,
        phase: "error",
        error: { code: event.code, retryable: event.retryable },
      };

    case "session/loaded": {
      const { view } = event;
      return {
        ...state,
        sessionId: view.session.id,
        session: view.session,
        items: view.items,
        concepts: conceptsOf(view),
        xp: xpOf(view),
        // §9.6: a resume lands on the first unanswered item, not at the
        // start — re-asking what they already answered would be a second
        // attempt they did not ask for.
        index: view.resume_position ?? 0,
        phase: phaseFor(view.session.status),
        elapsedMs: view.session.elapsed_ms ?? 0,
        ...freshItem(),
      };
    }

    case "session/start":
      return { ...state, phase: "answering", ...freshItem() };

    case "answer/draft":
      return { ...state, draft: event.value };

    case "answer/wager":
      return { ...state, wager: event.wager };

    case "answer/graded":
      return {
        ...state,
        phase: "feedback",
        result: event.result,
        mastery: mergeMastery(state.mastery, event.result),
      };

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
    case "item/skipped": {
      const next = state.index + 1;
      if (next >= state.items.length) {
        return { ...state, phase: endOfRound(state), ...freshItem() };
      }
      return { ...state, phase: "answering", index: next, ...freshItem() };
    }

    case "retry/offered":
      return {
        ...state,
        retry: { items: event.items, savedToReview: event.savedToReview },
      };

    case "retry/skipped":
      return { ...state, phase: "summary" };

    case "retry/start":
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

    case "stopwatch/tick": {
      const item = state.items[state.index];
      const perItemMs = item && event.itemMs !== undefined
        ? { ...state.perItemMs, [item.id]: event.itemMs }
        : state.perItemMs;
      return { ...state, elapsedMs: event.elapsedMs, perItemMs };
    }

    default:
      return state;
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

/** §9.2: a skip available from the start is a skip button; a skip after
 *  three hints is a way out. A returning item cannot be skipped again —
 *  it has already come back once, and a second skip would loop. */
export const canSkip = (state: QuizV2State): boolean => {
  const item = currentItem(state);
  return (
    state.phase === "answering" &&
    state.hints.length >= HINTS_PER_ITEM &&
    !item?.is_returning
  );
};

/** §9.2: once, after a WRONG main-round answer. Not after a partial one —
 *  a student being shown which halves of a case were right would be
 *  resubmitting against the feedback. */
export const canTryAgain = (state: QuizV2State): boolean =>
  state.phase === "feedback" &&
  state.round === "main" &&
  state.attempt < MAX_ATTEMPTS &&
  state.result?.outcome === "wrong" &&
  state.result?.can_try_again === true;

/** §5.4: the self-assess card replaces the verdict when we could not check
 *  it. "I got it" is stored for the score and is never evidence. */
export const needsSelfAssess = (state: QuizV2State): boolean =>
  state.phase === "feedback" && state.result?.outcome === "ungraded";

export const isLastItem = (state: QuizV2State): boolean =>
  state.index >= state.items.length - 1;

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
  const total = state.items.length;
  const position = Math.min(state.index, Math.max(0, total - 1));
  const marked = state.phase === "feedback" && state.result != null && !state.result.can_try_again;
  return { position, done: Math.min(total, state.index + (marked ? 1 : 0)), total };
};

/** §9.4: the XP chip is hidden entirely when the flag is off — not shown as
 *  zero, which would read as "you earned nothing". */
export const showsXp = (state: QuizV2State): boolean =>
  state.result?.xp?.enabled === true;
