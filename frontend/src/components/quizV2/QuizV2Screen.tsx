"use client";

/**
 * Quiz v2, end to end (Phase 3 step 17).
 *
 * The one stateful component: it owns the machine, calls the API, and
 * decides which screen is showing. Everything below it is presentational
 * and takes what it needs as props, which is why the twenty-six renderers,
 * the chrome, the feedback card and the summary are all testable without a
 * network.
 *
 * **The server's status decides the screen**, never a local flag. A student
 * who reloads mid-generation lands where the session actually is, not where
 * the client last remembered being.
 */

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useUser } from "@/context/UserContext";
import { useFlag } from "@/context/FlagsContext";
import { quizSummaryCtas } from "@/lib/learningHandoffs";
import { useStudyNavShown } from "../useRetentionNav";
import {
  abandonQuizV2Session,
  answerQuizV2Item,
  completeQuizV2Session,
  createQuizV2Session,
  fetchQuizV2RetrySet,
  fetchQuizV2Config,
  fetchQuizV2ItemSource,
  fetchQuizV2Session,
  newClientRequestId,
  reportQuizV2Item,
  selfAssessQuizV2Item,
  sendQuizV2DialogueTurn,
  skipQuizV2Item,
  startQuizV2Session,
} from "@/lib/quizV2/api";
import { fetchQuizV2Hint } from "@/lib/quizV2/api";
import { initialState, progress as progressOf, reduce } from "@/lib/quizV2/machine";
import { useQuizV2Generation } from "@/lib/quizV2/useGeneration";
import { useQuizV2DraftAutosave } from "@/lib/quizV2/useDraftAutosave";
import type { QuizV2Event, QuizV2State } from "@/lib/quizV2/machine";
import type {
  QuizV2Config,
  QuizV2Item,
  QuizV2ItemSource,
  QuizV2SummaryHandoff,
  QuizV2Wager,
} from "@/lib/quizV2/types";

import { BuildingPane, sessionHref } from "./sessionPanes";
import { UNNAMED_BACK, readEntry } from "@/lib/quizV2/entry";
import { historyTitle } from "@/lib/quizV2/history";
import { codeOf, creationFailure, refusalFor } from "@/lib/quizV2/refusals";
import type { Refusal } from "@/lib/quizV2/refusals";
import { QuizV2Root, screenOf } from "./QuizV2Root";
import type { QuizV2Screen } from "./QuizV2Root";
import { QuizV2Session } from "./QuizV2Session";
import { QuizV2LeaveDialog, QuizV2StaleDialog, START_FAILED } from "./QuizV2States";
import type { QuizExit } from "./SessionLayout";
import { FinishPane } from "./finishPanes";
import { homeHref } from "./launcher/launcherModel";

/**
 * The question itself, and the three side-effect buttons beside it.
 *
 * Its own component so `QuizV2Screen` stays under the complexity ratchet —
 * but it earns the split on its own terms too: skip, self-assess and report
 * are the three places a click goes to the server AND moves the machine,
 * and having them in one small file is how "what does Skip actually do"
 * stays answerable.
 *
 * Every one of them fires and forgets. The machine moves whatever the
 * request does, because a student who pressed Skip has skipped the
 * question — a failed POST is a lost telemetry row, not a reason to leave
 * them staring at a question they are done with.
 */
function SessionPane({
  userId,
  item,
  state,
  dispatch,
  title,
  exit,
  onCheck,
  onHint,
  typeName,
  checking = false,
  refusal = null,
  onRefusal,
  onRefused,
}: {
  userId: string | null;
  item: QuizV2Item;
  state: QuizV2State;
  dispatch: React.Dispatch<QuizV2Event>;
  /** The session frame's top bar: the quiz's title and the way out. */
  title: string;
  exit: QuizExit;
  onCheck: () => void;
  onHint: () => void;
  typeName?: string;
  checking?: boolean;
  /** What the server refused, in its own words. */
  refusal?: Refusal | null;
  onRefusal: (next: Refusal | null) => void;
  /** A thrown request this pane owns (Skip, self-assess, report). */
  onRefused: (err: unknown) => void;
}) {
  // §9.2's drawer, fetched the first time the student asks for it and
  // dropped when the question changes: most students never press G, and a
  // passage from the LAST question in the drawer would be worse than none.
  const [source, setSource] = React.useState<QuizV2ItemSource | null>(null);
  const [sourceLoading, setSourceLoading] = React.useState(false);
  React.useEffect(() => {
    setSource(null);
    setSourceLoading(false);
    // What the server refused was about the LAST question.
    onRefusal(null);
  }, [item.id, onRefusal]);

  return (
    <QuizV2Session
      state={state}
      dispatch={dispatch}
      title={title}
      exit={exit}
      onCheck={onCheck}
      onHint={onHint}
      onSkip={() => {
        if (userId) {
          void skipQuizV2Item(userId, item.id, {
            hints_taken: state.hints.length,
            last_position: state.index,
            version: state.version ?? undefined,
          }).then((moved) => dispatch({ type: "session/version", version: moved.version }))
            .catch(onRefused);
        }
        dispatch({ type: "item/skipped" });
      }}
      onTryAgain={() => dispatch({ type: "attempt/again" })}
      onSelfAssess={(gotIt) => {
        if (userId) void selfAssessQuizV2Item(userId, item.id, gotIt);
      }}
      onReport={() => {
        if (userId) void reportQuizV2Item(userId, item.id, { reason: "other" });
      }}
      onNext={() => dispatch({ type: "item/next" })}
      // §9.3: the retry round is extra, and its way out is always there.
      // No request: the answers already given in it are recorded, and the
      // summary's completion call is what ends the session.
      onSkipToResults={() => dispatch({ type: "retry/skipped" })}
      typeName={typeName}
      checking={checking}
      refusal={refusal}
      source={source}
      sourceLoading={sourceLoading}
      onAsk={(text, earlier) =>
        userId
          ? sendQuizV2DialogueTurn(userId, item.id, text, earlier).then((turn) => turn.reply)
          : Promise.resolve("")
      }
      onOpenSource={() => {
        if (!userId) return;
        setSourceLoading(true);
        const asked = item.id;
        void fetchQuizV2ItemSource(userId, item.id)
          .then((found) => {
            // The question may have moved on while the passage was in
            // flight; showing the previous item's material would be worse
            // than showing none.
            if (asked === item.id) setSource(found);
          })
          // An empty drawer, never a failed question: the drawer is help.
          .catch(() => undefined)
          .finally(() => setSourceLoading(false));
      }}
    />
  );
}

/** A type's display name, or none — the catalog is the only source. */
function typeNameOf(config: QuizV2Config | null, key: string): string | undefined {
  return config?.types.find((t) => t.key === key)?.name;
}

/**
 * What the frame needs to know: which screen this is, and whether this
 * failure is one a student can do anything about.
 *
 * A retry is offered only when the SERVER said the failure was retryable —
 * it refunded the rate-limit slot and knows; a button that re-ran a
 * generation which cannot succeed would spend a student's time proving it.
 */
function shellProps(
  state: QuizV2State,
  onRetry: () => void,
  onSetup: () => void,
  screen: QuizV2Screen,
) {
  return {
    // The screen the machine actually reached, passed in rather than
    // recomputed: `screenFor(status)` knows only the session's status.
    screen,
    errorCode: state.error?.code ?? null,
    onRetry: state.error?.retryable ? onRetry : undefined,
    onSetup,
  };
}

/**
 * Run something once per session, the first time the machine reaches a
 * phase.
 *
 * Two effects here need exactly this — finalise at the summary, ask for the
 * retry set when the main round ends — and both are requests that must not
 * repeat. The
 * server is idempotent about each, but a screen that re-posts on every
 * render would be asking it to prove that on every render.
 */
function useOncePerSession(
  state: QuizV2State,
  want: QuizV2State["phase"],
  ready: boolean,
  run: (sessionId: string) => void,
): void {
  const sessionId = state.sessionId;
  const done = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ready || state.phase !== want || !sessionId || done.current === sessionId) return;
    done.current = sessionId;
    run(sessionId);
    // `run` is re-created each render by design — it closes over the
    // latest state — and the ref, not the dependency list, is what keeps
    // this to one call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, ready, state.phase, want]);
}

/** Keyed by its session: "Run it again" and Try again open a new session
 *  at a new URL, and a screen that kept the old one's state would go on
 *  showing the quiz that had just ended. */
export function QuizV2Screen({ sessionId }: { sessionId?: string } = {}) {
  return <SessionScreen key={sessionId ?? "new"} sessionId={sessionId} />;
}

function SessionScreen({ sessionId }: { sessionId?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useUser();
  const [state, dispatch] = React.useReducer(reduce, initialState);
  const [config, setConfig] = React.useState<QuizV2Config | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const [starting, setStarting] = React.useState(false);

  // The one read of the URL (§9.1). Memoised on the query string, so the
  // effects below depend on a value that changes when the link changes and
  // not on every render.
  const read = React.useMemo(() => readEntry(params), [params]);
  // §3.6: a session has its own URL, `/quiz/session/[attemptId]`, so a
  // refresh resumes at the same question and phase. The path wins over
  // `?session=`, which is the older spelling the redirect still accepts.
  const entry = React.useMemo(
    () => (sessionId ? { ...read, sessionId } : read),
    [read, sessionId],
  );
  const { back, courseId } = entry;

  // The catalog: the session names a question's type from it. Choosing a
  // quiz is the quiz home's job (`launcher/QuizLauncher`), so this screen
  // reads nothing else, and a session without the catalog still runs.
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    void fetchQuizV2Config(userId)
      .then((cfg) => {
        if (live) setConfig(cfg);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [userId]);

  // What the server said no to, in its own words (§7). Not a boolean:
  // six of the thirteen codes are REFUSALS rather than failures, and
  // "that didn't send" is wrong for every one of them — the network was
  // fine, and retrying cannot work.
  const [refusal, setRefusal] = React.useState<Refusal | null>(null);
  /** Say it, or leave the question if it is no longer answerable. */
  const refuse = React.useCallback((err: unknown) => {
    // §3.6: the session moved on in another tab. Not a message over the
    // question: nothing on this screen can be sent any more.
    if (codeOf(err) === "QUIZ_V2_STALE") return dispatch({ type: "session/stale" });
    const found = refusalFor(err);
    if (found.fatal) {
      dispatch({ type: "generation/error", code: codeOf(err) ?? "", retryable: false });
      return;
    }
    setRefusal(found);
  }, []);

  /**
   * Open a quiz and go to it (handoff §10.3).
   *
   * The request answers as soon as the session and its plan exist — no
   * question has been written — and the session has its own URL (§3.6), so
   * this navigates there and the page it lands on follows the generation.
   * A reload in the middle of it is then just a reload.
   */
  const open = React.useCallback(async (body: Parameters<typeof createQuizV2Session>[1]) => {
    if (!userId || starting) return;
    setStarting(true);
    try {
      const created = await createQuizV2Session(userId, body);
      router.replace(sessionHref(created.session_id, params));
      // `starting` stays set: this screen is on its way out, and a button
      // that woke up again for a moment would build a second quiz.
    } catch (err) {
      dispatch({ type: "generation/error", ...creationFailure(err) });
      setStarting(false);
    }
  }, [userId, starting, router, params]);

  /**
   * Try again, from the error screen.
   *
   * The choices that built this quiz were made on the quiz home, a
   * navigation ago, so it is rebuilt from what the failed session recorded
   * about itself.
   */
  const retry = React.useCallback(() => {
    const failed = state.session;
    // The session was never read, or it is built and only its start did not
    // arrive: read it again, which starts it, rather than building a second
    // one.
    if (!failed || state.error?.code === START_FAILED) return window.location.reload();
    return open({
      course_id: failed.course_id,
      entry: failed.entry,
      length: failed.length,
      preset: failed.preset,
      types: failed.types,
      concepts: failed.plan?.concepts ?? [],
    });
  }, [state.session, state.error, open]);

  // The questions arrive after the session does; keep listening while they
  // are being written.
  useQuizV2Generation(userId, state, dispatch);
  // §9.2: the answer being written is kept, so a refresh restores it.
  useQuizV2DraftAutosave(userId, state, dispatch);

  /**
   * §9.3: ask what the retry round is, once the main one is over with
   * something missed. Its questions then follow with no screen in between.
   *
   * Asked rather than assumed, because the SERVER decides it: which five of
   * the misses are worth re-asking, whether an isomorph exists for each,
   * and how many concepts go to the review queue instead. The new versions
   * come back with the answer, so the round is not another generation.
   */
  useOncePerSession(state, "retry-wait", Boolean(userId), (id) => {
    void (async () => {
      try {
        const set = await fetchQuizV2RetrySet(userId!, id);
        dispatch({ type: "retry/items", items: set.items });
      } catch {
        // No round is a real answer: the quiz ends on its summary. A
        // student is not held on a screen because one request failed.
        dispatch({ type: "retry/items", items: [] });
      }
    })();
  });

  /**
   * §7: finalise the session once the student reaches the end.
   *
   * The evidence was already written one answer at a time — a quiz
   * abandoned at question eleven still taught the learning system eleven
   * things. What `complete` adds is the things that only exist for a
   * FINISHED session: its final state and the summary's "What next".
   *
   * Claimed once. The server is idempotent about it (§7's claim-once), but
   * a screen that re-posts on every render would be asking it to prove that
   * on every render.
   */
  // §19.3.6's "What next". The server decides which exits this result
  // earned — the concept that fell furthest, whether anything is due —
  // because every one of those is a learner-model question.
  const [handoffs, setHandoffs] = React.useState<QuizV2SummaryHandoff[]>([]);
  useOncePerSession(state, "summary", Boolean(userId), (id) => {
    void (async () => {
      try {
        const finished = await completeQuizV2Session(userId!, id);
        setHandoffs(finished.handoffs ?? []);
        dispatch({ type: "session/finished", session: finished.session, items: finished.items });
      } catch {
        // A failed finalise costs the summary's detail, not the screen: it
        // is drawn from what this sitting holds.
        dispatch({ type: "session/finished" });
      }
    })();
  });

  // §9.6: the hub's resume card links with `?session=`. Walking back into
  // a session is a read, never a POST — the clock is already running and
  // starting it again would reset `started_at` on a quiz the student is
  // halfway through.
  React.useEffect(() => {
    if (!userId || !entry.sessionId || state.sessionId) return;
    let live = true;
    void (async () => {
      try {
        const view = await fetchQuizV2Session(userId, entry.sessionId!);
        if (live) dispatch({ type: "session/loaded", view });
      } catch {
        if (live) {
          dispatch({
            type: "generation/error",
            code: "QUIZ_V2_SESSION_NOT_FOUND",
            retryable: false,
          });
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [userId, entry.sessionId, state.sessionId]);

  // The title is written by a model beside the questions, so a new quiz
  // has none when its screen opens. Read the session once its questions are
  // all written (the title, a few words, is done long before them); until
  // then, and for good if it failed, the top bar names the concepts.
  const [written, setWritten] = React.useState<string | null>(null);
  const titled = Boolean(state.session?.title || written);
  React.useEffect(() => {
    if (!userId || !state.sessionId || titled || state.generation !== "done") return;
    let live = true;
    void fetchQuizV2Session(userId, state.sessionId)
      .then((view) => {
        if (live && view.session.title) setWritten(view.session.title);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [userId, state.sessionId, state.generation, titled]);

  const begin = React.useCallback(async () => {
    if (!userId || !state.sessionId) return;
    try {
      await startQuizV2Session(userId, state.sessionId);
      dispatch({ type: "session/start" });
    } catch (err) {
      // Building has no question to float a refusal over. A session that
      // is gone, or open in another tab, is said the way it always is; a
      // start that simply did not arrive gets the error screen, whose Try
      // again opens the same quiz.
      if (codeOf(err) === "QUIZ_V2_STALE" || refusalFor(err).fatal) return refuse(err);
      dispatch({ type: "generation/error", code: START_FAILED, retryable: true });
    }
  }, [userId, state.sessionId, refuse]);

  // A quiz starts by itself, on its first question (owner decision,
  // 2026-12-08: no screen to confirm it on). That covers one still being
  // written, the moment its first question exists, and one that was built
  // and never started (`ready`: the Study hub's Resume card, the quiz
  // history). Once: the latch is what stops a re-render during the request
  // from starting it twice.
  const beginning = React.useRef<string | null>(null);
  React.useEffect(() => {
    const waitingToStart = state.phase === "building" && !state.begun && state.items.length > 0;
    if (!waitingToStart || beginning.current === state.sessionId) return;
    beginning.current = state.sessionId;
    void begin();
  }, [state.phase, state.begun, state.items.length, state.sessionId, begin]);

  const item = state.items[state.index] ?? null;

  // The answer is in flight (`4-5-checking`). Held here because the
  // request is here: the session only draws it.
  const [checking, setChecking] = React.useState(false);

  const check = React.useCallback(async () => {
    if (!userId || !item || !state.sessionId) return;
    setChecking(true);
    setRefusal(null);
    try {
      const result = await answerQuizV2Item(userId, item.id, {
        version: state.version ?? undefined,
        round: state.round,
        attempt: state.attempt,
        answer: state.draft ?? {},
        wager: state.wager as QuizV2Wager | null,
        hints_used: state.hints.length,
        client_request_id: newClientRequestId(),
      });
      dispatch({ type: "answer/graded", result });
    } catch (err) {
      // Said on the screen rather than thrown. Which words depends on
      // what the server refused: "say how sure you are" is a step they
      // missed, "that didn't send" is a network that failed, and telling
      // them the second when it was the first sends them to retry
      // something that will fail the same way.
      refuse(err);
    } finally {
      // Cleared whether the grade arrived or threw: a Check stuck on
      // "Checking…" after a failed request is a quiz a student cannot
      // leave by any means except reloading.
      setChecking(false);
    }
    // `state`, not a handful of its fields: this sends hints_used and
    // time_ms too, and a stale closure would report the wrong ones on
    // every answer after the first hint.
  }, [userId, item, state, refuse]);

  const hint = React.useCallback(async () => {
    if (!userId || !item) return;
    try {
      // The next rung: §19.3 numbers them from one, and the ladder
      // refuses a rung the student has not earned.
      const received = await fetchQuizV2Hint(userId, item.id, state.hints.length + 1);
      dispatch({ type: "hint/received", hint: received });
    } catch (err) {
      // This had no catch at all, so a refused rung was an unhandled
      // rejection and the student saw nothing happen.
      refuse(err);
    }
  }, [userId, item, state.hints.length, refuse]);

  // The MACHINE's phase, which the session load sets from the server's
  // status. Not a local flag: a student who reloads mid-generation must
  // land where the session actually is.
  // A session's own page has only its shape to show until the session has
  // been read.
  const screen = screenOf(state);
  // The one way out, last in the top bar on every state: back to the page
  // the quiz was opened from, or to the quiz home.
  const out = back
    ? { label: back.label === UNNAMED_BACK ? "Back" : back.label, href: back.href }
    : { label: "Quiz", href: homeHref(params, courseId) };
  // While there is work to keep it asks first; once the quiz is finished or
  // failed it is a plain link.
  const live = screen === "loading" || screen === "session";
  const exit: QuizExit = { ...out, onLeave: live ? () => setLeaving(true) : undefined };
  const title = historyTitle({
    title: state.session?.title ?? written,
    concepts: state.concepts,
  });
  /**
   * §9.6: Leave keeps the session.
   *
   * The POST is what makes the dialog's promise true — an `abandoned`
   * session is resumable for seven days and is what the Study hub's card
   * finds. Navigation does not wait for it: a student who pressed Leave has
   * left, and holding the screen on a request they cannot see would be the
   * app arguing with them. A failed POST costs the resume card, not the
   * work: the answers were committed one at a time as they were given.
   */
  const leaveTo = () => {
    if (userId && state.sessionId) {
      void abandonQuizV2Session(userId, state.sessionId).catch(() => undefined);
    }
    router.push(out.href);
  };
  // "Change the mix": back to the quiz home, where a quiz is chosen.
  const reconfigure = () =>
    router.push(entry.from === "builder" && back ? back.href : homeHref(params, courseId));
  // §19.3.6: a link to a page a `hide_*` flag hides would only land on the
  // dashboard (NavFeatureGate), so an exit to a hidden surface is dropped
  // rather than offered. The map is the dashboard's graph (#950), which is
  // always there.
  const studyVisible = useStudyNavShown();
  const tutorVisible = useFlag("hide_tutor") !== "on";
  const quizVisible = useFlag("hide_quiz") !== "on";
  const summaryCtas = quizSummaryCtas({
    handoffs,
    // The map is the dashboard's graph (the Tree page and `hide_tree` are
    // gone, #950), so it is always reachable.
    visibility: { study: studyVisible, tutor: tutorVisible, quiz: quizVisible, tree: true },
  });
  // The question screen draws the session frame itself, with its own
  // controls in the bar; the other four states share `QuizV2Root`'s.
  const onQuestion = screen === "session" && item !== null && !state.error;
  return (
    <>
      {onQuestion ? (
        <SessionPane
          userId={userId}
          item={item}
          state={state}
          dispatch={dispatch}
          title={title}
          exit={exit}
          onCheck={check}
          onHint={hint}
          typeName={typeNameOf(config, item.type)}
          checking={checking}
          refusal={refusal}
          onRefusal={setRefusal}
          onRefused={refuse}
        />
      ) : (
        <QuizV2Root
          {...shellProps(state, () => void retry(), reconfigure, screen)}
          title={title}
          exit={exit}
        >
          <BuildingPane screen={screen} state={state} />
          {screen === "summary" && (
            <FinishPane state={state} handoffs={summaryCtas} onRunAgain={retry} />
          )}
        </QuizV2Root>
      )}

      {state.stale && <QuizV2StaleDialog onReload={() => window.location.reload()} />}

      {leaving && (
        <QuizV2LeaveDialog
          // What already counts, so leaving is a decision rather than a
          // fear: the answers are evidence whether or not they finish.
          answered={progressOf(state).done}
          total={progressOf(state).total}
          onLeave={leaveTo}
          onStay={() => setLeaving(false)}
        />
      )}
    </>
  );
}
