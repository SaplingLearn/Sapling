"use client";

/**
 * The only place quiz effects happen: generate, answer, submit, navigate,
 * persist.
 *
 * `machine.ts` decides what the session looks like after an event and nothing
 * else. This hook drives it — it applies an event, reads the state that came
 * back, and fires whatever that state calls for. Chaining off the RETURNED
 * session rather than off a phase-watching `useEffect` is deliberate: an effect
 * keyed on `phase === "submitting"` re-fires whenever that phase is re-entered
 * (a dismissed submit error does exactly that), and double-submitting an attempt
 * is a 409 the student would have to read.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StudentConfidence } from "@/lib/api";
import { answerQuestion, generateQuiz, getAttempt, submitQuiz } from "./api";
import { QUIZ_ERROR_COPY, describeQuizError, type QuizError } from "./errors";
import { returnToSource } from "./exits";
import {
  canExit,
  canSubmitAnswer,
  conceptIdsOf,
  defaultConfigFor,
  errorReturnPhase,
  initialSession,
  reduce,
  type QuizEvent,
  type SessionConfig,
  type StartRequest,
} from "./machine";
import { loadPrefs, savePrefs } from "./prefs";
import { clearSession, persistSession, loadSession } from "./session";
import type { EntryRequest } from "./source";
import { useGamificationDelta } from "./useGamificationDelta";
import { useQuizConfig } from "./useQuizConfig";
import type { QuizConfig, QuizSession, SubmitResult } from "./types";
import { isWrittenType } from "./types";

export interface QuizActions {
  configure(open: boolean): void;
  setConfig(config: SessionConfig): void;
  start(request: StartRequest, config?: SessionConfig): void;
  select(index: number): void;
  write?(text: string): void;
  /** Learning-loop spec §13 A132: state (or, with null, take back) the current
   *  question's confidence. No request: the next `/answer` carries it. */
  setConfidence?(level: StudentConfidence | null): void;
  submitAnswer(): void;
  next(): void;
  /** Move to question `index` (back, or ahead to skip). Ignored mid-request. */
  goTo?(index: number): void;
  finish(): void;
  requestLeave(): void;
  cancelLeave(): void;
  confirmLeave(): void;
  resume(attemptId: string): void;
  practiseMissed(): void;
  nextInQueue(): void;
  exit(target?: string): void;
  /** #760: stop waiting on a generate or a submit (aborts the request). */
  cancel(): void;
  flag(): void;
  dismissError(): void;
  retry(): void;
}

export interface QuizSessionHandle {
  session: QuizSession;
  /** A quiz call is in flight. The phase alone can't say so — `active` covers
   *  both "waiting for you" and "waiting for the server". */
  pending: boolean;
  config: QuizConfig | null;
  actions: QuizActions;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** The path part of a destination, without its query or hash. */
function pathnameOf(href: string): string {
  return href.split(/[?#]/, 1)[0];
}

/**
 * Send the student to `destination`, by the mechanism that destination actually
 * needs.
 *
 * A different route is a NAVIGATION: the router's job, and it works.
 *
 * The same route with a different query is NOT a navigation — the route tree is
 * identical and only client-side search params differ. Asking the App Router for
 * one is a no-op it never commits: `router.push` was tried, then
 * `router.replace`, and the browser lane measured the address bar unchanged
 * twenty seconds after Done both times, while every other effect of the exit
 * (the phase reset, the cleared storage, the ranked card back on screen) landed
 * exactly as written. A QuizScreen-level test pins the same thing from the other
 * side: one router call, correct target, nothing re-issuing the deep link — the
 * call simply does not move the URL.
 *
 * Changing search params in place is what the History API is for, and Next 15+
 * supports it explicitly for this case, threading the change back into
 * `usePathname`/`useSearchParams`. Using the navigation API for navigations and
 * the URL API for URL edits is the fix; reaching for `history` to force a
 * navigation the router refused would have been the hack.
 *
 * `window.location.pathname` is the ground truth for "where am I", deliberately
 * in place of `usePathname()` — a hook value that is one render stale, or null
 * outside the App Router, would silently route us back to the broken branch.
 */
function goTo(destination: string, router: { push(href: string): void }): void {
  const here = typeof window === "undefined" ? null : window.location.pathname;
  if (here !== null && pathnameOf(destination) === here) {
    // The state argument MUST be null, and that is the whole integration.
    //
    // Next patches `history.replaceState` (app-router.js, 16.2.9) and bails out
    // of its own hook before doing anything:
    //
    //     if (data?.__NA || data?._N) return originalReplaceState(data, _, url)
    //
    // — the guard that stops Next's internal navigations from looping. Passing
    // `window.history.state` hands it the state Next itself wrote, `__NA: true`
    // and all, so it takes that branch: the address bar changes and
    // `applyUrlFromHistoryPushReplace(url)` never runs, which is exactly the
    // half-fixed symptom the lane saw — URL clean, `useSearchParams()` still
    // holding `?concept=`, card still pinned.
    //
    // Nothing is lost by passing null: `copyNextJsInternalHistoryState` starts
    // from `{}` and copies `__NA` and `__PRIVATE_NEXTJS_INTERNALS_TREE` off the
    // CURRENT entry, so the router state is preserved by Next rather than by us.
    // Preserving it ourselves is what broke it.
    window.history.replaceState(null, "", destination);
    return;
  }
  router.push(destination);
}

/**
 * Tell any mounted graph that mastery just moved.
 *
 * Refreshing the graph after a quiz has always been purely navigational — leave
 * the quiz, land on `/dashboard`, and its own mount-time `getGraph` picks up the new
 * score (R5 §C). That still works, but it is nothing for a graph already on
 * screen, so submit announces itself. Cheap and advisory: nothing listens today
 * and nothing has to.
 *
 * Dispatched here rather than from the results screen because this is the one
 * place that knows a submit actually LANDED — a component firing it on render
 * would repeat it on every re-render of the same result.
 */
function announceGraphChanged(conceptId: string, result: SubmitResult): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("sapling:graph-changed", {
      detail: {
        conceptId,
        masteryBefore: result.mastery_before,
        masteryAfter: result.mastery_after,
      },
    }),
  );
}

/**
 * Retries exactly once, and only for a transport failure.
 *
 * `/answer` is idempotent on `(attempt_id, question_index)`, so a retry after a
 * dropped connection is safe: if the first call actually landed, the second
 * returns the recorded response with `recorded: false`, which the machine
 * advances on regardless (invariant 6). A 4xx is never retried — repeating a
 * rejected request just spends the student's rate limit.
 */
async function withNetworkRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (describeQuizError(err).code !== "NETWORK") throw err;
    return call();
  }
}

/**
 * Client-side ceilings on the two calls a student waits on with nothing else to
 * do (#760). Before these, a `/generate` that never answered (a dropped proxy
 * connection, a wedged worker) left the skeleton up forever.
 *
 * Generation is bounded server-side per agent run (`QUIZ_GENERATION_TIMEOUT_SEC`,
 * 90s; the item checks on a run's questions run inside that bound too, #866 K44)
 * and may run one top-up after the first, so the client allows both plus
 * headroom — it is a backstop for a request the server has lost, never a
 * second, tighter budget (backend tests/test_quiz_learning_routes.py pins it
 * above the two bounds). Submit is plain database work.
 */
export const GENERATE_TIMEOUT_MS = 200_000;
export const SUBMIT_TIMEOUT_MS = 45_000;

type RequestKind = "generate" | "answer" | "submit" | "resume";

/** One quiz call in flight. Its token is how a chain asks "am I still the
 *  request this session is waiting for?" after every await. */
interface InFlight {
  token: number;
  kind: RequestKind;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout> | null;
  timedOut: boolean;
}

/**
 * `embedded`: the session runs inside another surface (the Tutor's artifacts
 * pane). The attempts are the same real ones (generate, answer, submit), but
 * the session is not written to this tab's stored quiz (it would replace a
 * quiz the /quiz page has in progress), and leaving or finishing goes back to
 * the session's own start (`home`) instead of navigating anywhere.
 */
export interface QuizSessionOptions {
  embedded?: boolean;
  /** Every generate asks for the concept as named (`explicit_concept`): a
   *  practice set the student asked the Tutor for. Default off. */
  explicitConcept?: boolean;
}

export function useQuizSession(userId: string, entry: EntryRequest, options: QuizSessionOptions = {}): QuizSessionHandle {
  const embedded = options.embedded ?? false;
  const explicitConcept = options.explicitConcept ?? false;
  const router = useRouter();
  // Embedded, the stored session is a no-op, so every chain below reads the same.
  const store = useMemo(
    () => (embedded
      ? { persist: () => {}, clear: () => {}, load: () => null }
      : { persist: persistSession, clear: clearSession, load: loadSession }),
    [embedded],
  );
  const { config } = useQuizConfig();
  const gamification = useGamificationDelta(userId);

  const [session, setSession] = useState<QuizSession>(() =>
    initialSession(entry, null, loadPrefs()),
  );
  const [pending, setPendingState] = useState(false);

  // The async chains read the session through this ref: a closure captured at
  // render time is one event behind by the time an await resolves.
  const sessionRef = useRef(session);
  // False once the screen is gone. The chains below are deliberately NOT
  // cancelled on unmount — an `/answer` that was already sent must still reach
  // `/submit`, or the student's last answer is scored as missing — but the
  // state they set on the way is nobody's, so this makes "the screen left, the
  // request didn't" explicit instead of relying on React 18 no longer warning.
  const mountedRef = useRef(true);
  const submittingRef = useRef<string | null>(null);
  // The item whose `/answer` is in flight, as `attemptId:index`. Without it a
  // double-click fires the request twice: the phase stays `active` for the whole
  // round trip, so neither `canSubmitAnswer` nor a `phase !== "active"` disabled
  // check rules the second press out.
  const answeringRef = useRef<string | null>(null);
  const configAppliedRef = useRef(false);
  const autoResumedRef = useRef(false);

  // #760: every call in flight, by token. `pending` is "this map is non-empty",
  // so one call finishing can no longer clear the flag while another (a resume
  // under a generate, a submit chained off an answer) is still running — the
  // old single boolean was set and cleared by all four chains at once. And each
  // chain checks its OWN token after every await, so a cancelled or superseded
  // call lands nowhere, whichever kind it is (only generate used to check).
  const inFlightRef = useRef(new Map<number, InFlight>());
  const tokenSeqRef = useRef(0);

  const syncPending = useCallback(() => {
    if (mountedRef.current) setPendingState(inFlightRef.current.size > 0);
  }, []);

  const begin = useCallback((kind: RequestKind, timeoutMs?: number): InFlight => {
    tokenSeqRef.current += 1;
    const request: InFlight = {
      token: tokenSeqRef.current,
      kind,
      controller: new AbortController(),
      timer: null,
      timedOut: false,
    };
    if (timeoutMs !== undefined) {
      request.timer = setTimeout(() => {
        request.timedOut = true;
        request.controller.abort();
      }, timeoutMs);
    }
    inFlightRef.current.set(request.token, request);
    syncPending();
    return request;
  }, [syncPending]);

  const isLive = useCallback(
    (request: InFlight) => inFlightRef.current.get(request.token) === request,
    [],
  );

  const end = useCallback((request: InFlight) => {
    if (request.timer !== null) clearTimeout(request.timer);
    if (inFlightRef.current.get(request.token) === request) {
      inFlightRef.current.delete(request.token);
      syncPending();
    }
  }, [syncPending]);

  /** Abort and forget every call of one kind. The chains see `isLive` go false
   *  and drop whatever they were about to apply. */
  const abandonRequests = useCallback((kind: RequestKind) => {
    for (const request of Array.from(inFlightRef.current.values())) {
      if (request.kind !== kind) continue;
      request.controller.abort();
      end(request);
    }
  }, [end]);

  /** Apply one event, persist the outcome, and hand it back so the caller can
   *  decide what the new phase requires. */
  const apply = useCallback((event: QuizEvent): QuizSession => {
    const next = reduce(sessionRef.current, event);
    if (next !== sessionRef.current) {
      sessionRef.current = next;
      // The ref and the record are updated either way: a chain that outlives
      // the screen still has to leave a resumable session behind. Only the
      // render is skipped.
      if (mountedRef.current) setSession(next);
      store.persist(next);
    }
    return next;
  }, [store]);

  // Once `/config` lands, adopt its defaults — but only while nothing is in
  // flight and only if the student hasn't already chosen. The first paint uses
  // the pre-config scalar so the "5 questions, medium" line isn't blank.
  //
  // `SET_CONFIG` is refused mid-quiz, so the flag is set only once the machine
  // ACCEPTED it and the effect re-runs on the phase: a `/config` that resolves
  // during a fast start or a `?attempt=` auto-resume would otherwise mark itself
  // applied while being dropped, and the defaults would never land.
  useEffect(() => {
    if (!config || configAppliedRef.current) return;
    const desired = defaultConfigFor(config, loadPrefs(config));
    if (apply({ type: "SET_CONFIG", config: desired }).config === desired) {
      configAppliedRef.current = true;
    }
  }, [config, apply, session.phase]);

  // Persist on unmount and on a tab close, so "answered then navigated away" is
  // resumable even though no transition fired on the way out.
  useEffect(() => {
    mountedRef.current = true;
    const flush = () => store.persist(sessionRef.current);
    window.addEventListener("beforeunload", flush);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [store]);

  const runGenerate = useCallback(
    async (from: QuizSession) => {
      if (!from.conceptId) {
        // Defensive: every start affordance names a concept. If one ever
        // doesn't, say something true rather than "something went wrong on our
        // side" — the student's move is to pick a different concept.
        apply({
          type: "GENERATE_FAILED",
          error: {
            code: "QUIZ_CONCEPT_NOT_FOUND",
            message: QUIZ_ERROR_COPY.QUIZ_CONCEPT_NOT_FOUND,
            retryable: false,
          },
        });
        return;
      }
      // A newer generation supersedes any older one still in flight.
      abandonRequests("generate");
      const request = begin("generate", GENERATE_TIMEOUT_MS);
      // Snapshot XP now so the results screen has a "before" to subtract from.
      void gamification.snapshotBefore();
      // One quiz over several concepts (a `concepts=` link). Named only then:
      // every other start is requested exactly as before.
      const conceptNodeIds = conceptIdsOf(from.scope);
      try {
        const result = await generateQuiz({
          userId,
          conceptNodeId: from.conceptId,
          ...(conceptNodeIds ? { conceptNodeIds } : {}),
          numQuestions: from.config.count,
          difficulty: from.config.difficulty,
          questionFormat: from.config.questionFormat,
          // W7.8: Exam Twin is score-only / tool-light on the server.
          sessionMode: from.config.sessionMode,
          // G5: set only by PRACTISE_MISSED, so an ordinary start sends
          // nothing and the route behaves exactly as it always has.
          sourceAttemptId: from.sourceAttemptId,
          signal: request.controller.signal,
          ...(explicitConcept ? { explicitConcept: true } : {}),
        });
        if (!isLive(request)) return;
        apply({ type: "GENERATED", result });
      } catch (err) {
        if (!isLive(request)) return;
        apply({
          type: "GENERATE_FAILED",
          error: request.timedOut
            ? {
              code: "QUIZ_GENERATION_TIMEOUT",
              message: QUIZ_ERROR_COPY.QUIZ_GENERATION_TIMEOUT,
              retryable: true,
            }
            : describeQuizError(err),
        });
      } finally {
        end(request);
      }
    },
    [abandonRequests, apply, begin, end, explicitConcept, gamification, isLive, userId],
  );

  const runSubmit = useCallback(
    async (from: QuizSession) => {
      const attemptId = from.attemptId;
      if (!attemptId || submittingRef.current === attemptId) return;
      submittingRef.current = attemptId;
      const request = begin("submit", SUBMIT_TIMEOUT_MS);
      try {
        // Belt and braces: the server reconciles against `quiz_responses` and a
        // recorded row always wins, so this payload only covers questions whose
        // `/answer` call was lost.
        const answers = from.items
          .filter(i => i.selectedIndex !== null)
          .map(i => ({
            question_id: i.question.id,
            selected_label: i.question.options[i.selectedIndex as number]?.label ?? "",
          }));
        const result = await submitQuiz(attemptId, answers, request.controller.signal);
        const xp = await gamification.deltaAfterSubmit();
        // Cancelled while scoring: the student is back in the quiz and asked
        // not to be moved. If the server did score it, "See results" will say
        // so (409 → already scored) rather than this landing under them.
        if (!isLive(request)) return;
        apply({ type: "SUBMITTED", result, xp });
        store.clear();
        announceGraphChanged(from.conceptId, result);
      } catch (err) {
        if (!isLive(request)) return;
        apply({
          type: "SUBMIT_FAILED",
          error: request.timedOut
            ? { code: "TIMEOUT", message: QUIZ_ERROR_COPY.TIMEOUT, retryable: true }
            : describeQuizError(err),
        });
      } finally {
        // Only release the double-submit latch if it is still ours: a cancel
        // already released it, and a newer submit may hold it now.
        if (isLive(request) && submittingRef.current === attemptId) submittingRef.current = null;
        end(request);
      }
    },
    [apply, begin, end, gamification, isLive, store],
  );

  const runResume = useCallback(
    async (attemptId: string) => {
      const request = begin("resume");
      try {
        const detail = await getAttempt(attemptId);
        if (!isLive(request)) return;
        if (!detail.resumable) {
          apply({
            type: "FAILED",
            error: {
              code: "QUIZ_ATTEMPT_NOT_RESUMABLE",
              message: QUIZ_ERROR_COPY.QUIZ_ATTEMPT_NOT_RESUMABLE,
              retryable: false,
            } satisfies QuizError,
          });
          return;
        }
        const stored = store.load();
        apply({ type: "RESUME", detail, stored });
        void gamification.snapshotBefore();
      } catch (err) {
        if (!isLive(request)) return;
        apply({ type: "FAILED", error: describeQuizError(err) });
      } finally {
        end(request);
      }
    },
    [apply, begin, end, gamification, isLive, store],
  );

  const submitAnswer = useCallback(async () => {
    // SUBMIT_ANSWER is the machine's own guard against a submit with nothing
    // selected; dispatching it keeps the transition table honest even though it
    // is state-neutral, and `canSubmitAnswer` is the same predicate the footer
    // button disables on.
    const current = apply({ type: "SUBMIT_ANSWER" });
    if (!canSubmitAnswer(current) || !current.attemptId) return;
    const item = current.items[current.cursor];
    const attemptId = current.attemptId;
    const inFlight = `${attemptId}:${item.index}`;
    if (answeringRef.current === inFlight) return;
    answeringRef.current = inFlight;
    const request = begin("answer");
    try {
      const result = await withNetworkRetry(() =>
        answerQuestion(attemptId, {
          questionIndex: item.index,
          selectedIndex: item.selectedIndex,
          ...(isWrittenType(item.question.type) ? { answerText: item.answerText ?? "" } : {}),
          questionId: item.question.id,
          // §13 A132: whatever was chosen when Submit was pressed; nothing at
          // all when the control was skipped.
          ...(item.confidence ? { confidence: item.confidence } : {}),
        }),
      );
      if (!isLive(request)) return;
      const next = apply({ type: "ANSWER_RECORDED", result });
      if (next.phase === "submitting") await runSubmit(next);
    } catch (err) {
      if (!isLive(request)) return;
      apply({ type: "ANSWER_FAILED", error: describeQuizError(err) });
    } finally {
      answeringRef.current = null;
      end(request);
    }
  }, [apply, begin, end, isLive, runSubmit]);

  // A `?attempt=<id>` entry (the resume strip, or a leave-and-return link) picks
  // the quiz back up without a stop on home.
  useEffect(() => {
    if (autoResumedRef.current || !entry.attempt || !userId) return;
    autoResumedRef.current = true;
    void runResume(entry.attempt);
  }, [entry.attempt, userId, runResume]);

  const actions = useMemo<QuizActions>(() => {
    const start = (request: StartRequest, override?: SessionConfig) => {
      const next = apply({
        type: "START",
        start: request,
        config: override ?? sessionRef.current.config,
      });
      if (next.phase === "generating") void runGenerate(next);
    };

    return {
      configure: open => {
        apply({ type: "CONFIGURE", open });
      },

      setConfig: next => {
        const applied = apply({ type: "SET_CONFIG", config: next });
        if (applied.config === next) {
          savePrefs({ count: next.count, difficulty: next.difficulty, feedback: next.feedback,
            ...(next.questionFormat ? { questionFormat: next.questionFormat } : {}) });
        }
      },

      start,

      select: index => {
        apply({ type: "SELECT", index });
      },
      write: text => {
        if (!answeringRef.current) apply({ type: "WRITE", text });
      },
      // Refused while the answer is in flight, like `write`: the request
      // already carries the level it was sent with.
      setConfidence: level => {
        if (!answeringRef.current) apply({ type: "CONFIDENCE", level });
      },

      submitAnswer: () => {
        void submitAnswer();
      },

      next: () => {
        const next = apply({ type: "NEXT" });
        if (next.phase === "submitting") void runSubmit(next);
      },

      goTo: index => {
        // Never while an answer is on its way: its response is placed by the
        // question it was FOR, and the cursor must still be there to take it.
        if (answeringRef.current) return;
        apply({ type: "GO_TO", index });
      },

      finish: () => {
        const next = apply({ type: "FINISH" });
        if (next.phase === "submitting") void runSubmit(next);
      },

      requestLeave: () => {
        apply({ type: "REQUEST_LEAVE" });
      },

      cancelLeave: () => {
        apply({ type: "CANCEL_LEAVE" });
      },

      confirmLeave: () => {
        const next = apply({ type: "CONFIRM_LEAVE" });
        if (next.phase !== "paused") return;
        // Embedded, the attempt stays unfinished on the server (Quiz offers
        // it to resume) and the session goes back to its start.
        if (embedded) {
          apply({ type: "EXIT" });
          return;
        }
        // `apply` already persisted it; the navigation is what makes the answers
        // recoverable from anywhere the student lands next.
        goTo(returnToSource(next), router);
      },

      resume: attemptId => {
        void runResume(attemptId);
      },

      practiseMissed: () => {
        const current = sessionRef.current;
        const result = current.result;
        if (!result) return;
        const missed = Math.max(result.total - result.score, 1);
        const min = config?.num_questions.min ?? 1;
        const max = config?.num_questions.max ?? missed;
        const next = apply({
          type: "PRACTISE_MISSED",
          missedCount: result.total - result.score,
          numQuestions: clamp(missed, min, max),
        });
        if (next.phase === "generating") void runGenerate(next);
      },

      nextInQueue: () => {
        const next = apply({ type: "NEXT_IN_QUEUE" });
        if (next.phase === "generating") void runGenerate(next);
      },

      exit: target => {
        const current = sessionRef.current;
        if (!canExit(current)) return;
        // Read the destination BEFORE the reset: `returnToSource` falls back to
        // the tree focused on `conceptId`, which EXIT clears.
        const destination = target ?? returnToSource(current);
        // Exitable mid-generate (#760): the request is abandoned, not awaited.
        abandonRequests("generate");
        apply({ type: "EXIT" });
        store.clear();
        if (!embedded) goTo(destination, router);
      },

      cancel: () => {
        const phase = sessionRef.current.phase;
        if (phase === "generating") abandonRequests("generate");
        else if (phase === "submitting") {
          abandonRequests("submit");
          // Released here, not by the aborted chain: "See results" must be able
          // to submit again straight away.
          submittingRef.current = null;
        } else return;
        apply({ type: "CANCEL" });
      },

      flag: () => {
        apply({ type: "FLAG" });
      },

      dismissError: () => {
        apply({ type: "DISMISS_ERROR" });
      },

      retry: () => {
        const failed = sessionRef.current;
        if (failed.phase !== "error") return;
        const back = errorReturnPhase(failed);
        const next = apply({ type: "DISMISS_ERROR" });
        if (back === "submitting") void runSubmit(next);
        else if (back === "home" && next.conceptId) {
          const generating = apply({
            type: "START",
            start: {
              intent: next.intent,
              scope: next.scope,
              conceptId: next.conceptId,
              courseId: next.courseId,
              // G5: retrying a failed PRACTISE_MISSED must still be a
              // practice run. `START` clears `sourceAttemptId` (a fresh quiz
              // practises nothing unless asked), so without carrying it here
              // "Try again" quietly turns "the ones you missed" into an
              // ordinary generation — the exact failure the honest label was
              // added to prevent, now invisible because the label would be
              // right about the quiz it silently became.
              sourceAttemptId: next.sourceAttemptId,
            },
            config: next.config,
          });
          if (generating.phase === "generating") void runGenerate(generating);
        } else if (back === "active") void submitAnswer();
      },
    };
  }, [abandonRequests, apply, config, embedded, router, runGenerate, runResume, runSubmit, store, submitAnswer]);

  return { session, pending, config, actions };
}
