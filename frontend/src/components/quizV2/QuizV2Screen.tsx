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
  fetchQuizV2Reviews,
  fetchQuizV2Setup,
  newClientRequestId,
  reportQuizV2Item,
  selfAssessQuizV2Item,
  sendQuizV2DialogueTurn,
  sendQuizV2Stopwatch,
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
  QuizV2Summary as QuizV2SummaryPayload,
  QuizV2SummaryHandoff,
  QuizV2Wager,
} from "@/lib/quizV2/types";

import { QuizV2Builder } from "./builder/QuizV2Builder";
import { QuizV2Preview } from "./QuizV2Preview";
import { BuildingPane, NO_EXAM_PRESET, hasExam, isOpening, plannedOr, sessionHref } from "./sessionPanes";
import { QuizV2Reviews } from "./QuizV2Reviews";
import type { QuizV2ReviewPlan } from "./QuizV2Reviews";
import { QuizV2RetryIntro } from "./QuizV2RetryIntro";
import { readEntry } from "@/lib/quizV2/entry";
import { codeOf, creationFailure, refusalFor } from "@/lib/quizV2/refusals";
import type { Refusal } from "@/lib/quizV2/refusals";
import { useQuizV2Stopwatch } from "@/lib/quizV2/useStopwatch";
import type { StopwatchControls } from "@/lib/quizV2/useStopwatch";
import { QuizV2Root, screenOf } from "./QuizV2Root";
import type { QuizV2Screen } from "./QuizV2Root";
import { PracticePane } from "./practice/PracticePane";
import { QuizV2Session } from "./QuizV2Session";
import { QuizV2Setup } from "./QuizV2Setup";
import type { SetupChoice } from "./QuizV2Setup";
import { QuizV2LeaveDialog, QuizV2StaleDialog } from "./QuizV2States";
import { FinishPane, hubAfter } from "./finishPanes";

const EMPTY_CHOICE: SetupChoice = {
  concepts: [],
  length: "standard",
  preset: "ai_next_exam",
  types: [],
  stopwatchOn: true,
  prereqWarmups: false,
};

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
  onCheck,
  onHint,
  onLeave,
  watch,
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
  onCheck: () => void;
  onHint: () => void;
  onLeave: () => void;
  watch: StopwatchControls;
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
  }, [item.id]);

  return (
    <QuizV2Session
      state={state}
      dispatch={dispatch}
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
      onLeave={onLeave}
      watch={watch}
      typeName={typeName}
      checking={checking}
      refusal={refusal}
      onRefusal={onRefusal}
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

/**
 * What to build, for the three ways a quiz is started.
 *
 * Pulled out of the screen because it is three decisions, not one, and
 * they are the decisions a reader most often comes here to check:
 *
 * - **Practice from your files** (§6.8): the paper has already chosen the
 *   concepts and the types, so a twin session sends the SET and nothing
 *   else about shape.
 * - **A quick review** (§16): an ORDINARY session on the due concepts.
 *   No review mode, no second grader, no separate rules (owner decision,
 *   2026-12-05) — the only differences are which concepts, that it is
 *   short, and that the row records where the student came from.
 * - **Everything else**: what the picker says.
 */
function quizRequest(
  choice: SetupChoice,
  entry: string,
  sourceSetId?: string,
  reviewConcepts?: string[],
  stopwatchOn?: boolean,
) {
  const review = Boolean(reviewConcepts?.length);
  return {
    entry: sourceSetId ? "files" : review ? "quick_review" : entry,
    source_set_id: sourceSetId,
    length: review ? "quick" : choice.length,
    preset: choice.preset,
    types: choice.types,
    concepts: review ? reviewConcepts! : choice.concepts,
    // Practice from your files has its own Stopwatch switch (`pe-settings`).
    stopwatch_on: stopwatchOn ?? choice.stopwatchOn,
    prereq_warmups: choice.prereqWarmups,
  };
}

/**
 * §16's quick reviews, with its own read.
 *
 * Self-contained rather than fed by the screen, for the same reason
 * `SetupPane` is: the screen is already at the complexity the ratchet
 * allows, and a due-concept query belongs to the one pane that asks it.
 * Nobody who opens the Builder pays for this read.
 */
function ReviewsPane({
  userId,
  courseId,
  starting,
  onStart,
  onBack,
}: {
  userId: string | null;
  courseId: string | null;
  starting: boolean;
  onStart: (conceptIds: string[]) => void;
  onBack: () => void;
}) {
  const [plan, setPlan] = React.useState<QuizV2ReviewPlan | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    setLoading(true);
    void fetchQuizV2Reviews(userId, { courseId })
      .then((found) => {
        if (live) setPlan(found);
      })
      // A failed read leaves "nothing due", which is what an empty one
      // says too — a quick review is help, not a promise, and an error
      // screen here would be worse than the truth being briefly unknown.
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [userId, courseId]);

  return (
    <QuizV2Reviews
      plan={plan}
      loading={loading}
      starting={starting}
      onStart={onStart}
      onBack={onBack}
    />
  );
}

/**
 * Browse, or configure (§9.1).
 *
 * `chosen` is null until the student says, so a link's concepts — which
 * arrive a render after the screen mounts — still get to decide. Someone
 * who named a concept has already browsed somewhere else; someone who
 * opened /quiz with nothing in hand has not.
 */
export function browseByDefault(
  chosen: boolean | null,
  fromLink: readonly string[],
  picked: readonly string[],
): boolean {
  if (chosen !== null) return chosen;
  return fromLink.length === 0 && picked.length === 0;
}

/** A type's display name, or none — the catalog is the only source. */
function typeNameOf(config: QuizV2Config | null, key: string): string | undefined {
  return config?.types.find((t) => t.key === key)?.name;
}

/**
 * Choosing what to practise: the picker, or §6.8's own flow.
 *
 * One component rather than two branches in the screen, because the
 * screen is already at the complexity the ratchet allows — and because
 * "which of the two ways in is this" is one question, asked once.
 *
 * Practice from your files sits IN FRONT of the picker rather than
 * inside it: a student's own paper chooses the concepts and the types,
 * so none of the picker's questions apply to it.
 */
function SetupPane({
  files,
  reviews,
  onStartReview,
  config,
  userId,
  courseId,
  concepts,
  choice,
  setChoice,
  browsing,
  setBrowsing,
  onStart,
  onStartFromFiles,
  onFilesBack,
  onOpenSession,
  onFiles,
  onReviews,
  starting,
  backLabel,
  onBack,
}: {
  files: boolean;
  /** §16: show the quick-reviews pane instead of the picker. */
  reviews: boolean;
  onStartReview: (conceptIds: string[]) => void;
  config: QuizV2Config | null;
  userId: string | null;
  courseId?: string | null;
  concepts: Parameters<typeof QuizV2Setup>[0]["concepts"];
  choice: SetupChoice;
  setChoice: React.Dispatch<React.SetStateAction<SetupChoice>>;
  browsing: boolean;
  setBrowsing: (next: boolean) => void;
  onStart: () => void;
  onStartFromFiles: (setId: string, options?: { stopwatchOn: boolean }) => void;
  onFilesBack: () => void;
  /** The files library's Start and Review: a practice that already exists. */
  onOpenSession: (sessionId: string) => void;
  onFiles: () => void;
  onReviews: () => void;
  starting: boolean;
  backLabel?: string;
  onBack?: () => void;
}) {
  // §16: a student who came to clear what is due has already chosen, so
  // none of the picker's questions apply to them — the same reason
  // Practice from your files stands in front of it.
  if (reviews) {
    return (
      <ReviewsPane
        userId={userId}
        courseId={courseId ?? null}
        starting={starting}
        onStart={onStartReview}
        onBack={onBack ?? (() => undefined)}
      />
    );
  }
  if (files) {
    return (
      <PracticePane
        userId={userId}
        courseId={courseId}
        // The catalog's display name, or the raw key: a blueprint row
        // with a type this build does not know is still a question off
        // the student's paper, and naming it something beats naming it
        // nothing.
        typeName={(key) => typeNameOf(config, key) ?? key}
        starting={starting}
        onStart={onStartFromFiles}
        onBack={onFilesBack}
        backLabel="Quiz Builder"
        onOpenSession={onOpenSession}
      />
    );
  }
  if (!config) return null;
  return (
    <PickPane
      config={config}
      concepts={concepts}
      choice={choice}
      setChoice={setChoice}
      browsing={browsing}
      setBrowsing={setBrowsing}
      onStart={onStart}
      starting={starting}
      backLabel={backLabel}
      onBack={onBack}
      onFiles={onFiles}
      onReviews={onReviews}
    />
  );
}

/**
 * Choosing what the quiz is about, then how it works (§9.1).
 *
 * The Builder and Setup are one step of the flow with two screens, and they
 * share a selection, so they share a component rather than two copies of
 * the same `choice.concepts` plumbing.
 */
function PickPane({
  config,
  concepts,
  choice,
  setChoice,
  browsing,
  setBrowsing,
  onStart,
  starting,
  backLabel,
  onBack,
  onFiles,
  onReviews,
}: {
  config: QuizV2Config;
  concepts: Parameters<typeof QuizV2Setup>[0]["concepts"];
  choice: SetupChoice;
  setChoice: React.Dispatch<React.SetStateAction<SetupChoice>>;
  browsing: boolean;
  setBrowsing: (next: boolean) => void;
  onStart: () => void;
  starting: boolean;
  backLabel?: string;
  onBack?: () => void;
  /** §6.8: leave the picker for Practice from your files. */
  onFiles?: () => void;
  onReviews?: () => void;
}) {
  if (browsing) {
    return (
      <QuizV2Builder
        concepts={concepts}
        selected={choice.concepts}
        onSelected={(update) => {
          // Picking in the Builder IS browsing, so say so. Until someone
          // says, `browseByDefault` reads "has a concept in hand" as
          // "arrived with one, skip the Builder", and the first pick here
          // is exactly that: it opened Setup under the student's cursor
          // with one concept, and the tray was never reached.
          setBrowsing(true);
          setChoice((c) => ({ ...c, concepts: update(c.concepts) }));
        }}
        onSetUp={() => setBrowsing(false)}
        backLabel={backLabel}
        onBack={onBack}
        onFiles={onFiles}
        onReviews={onReviews}
      />
    );
  }
  return (
    <QuizV2Setup
      config={config}
      concepts={concepts}
      value={choice}
      onChange={setChoice}
      onStart={onStart}
      starting={starting}
      backLabel={backLabel}
      onBack={onBack}
      onBrowse={() => setBrowsing(true)}
      hasExam={hasExam(concepts)}
    />
  );
}

/**
 * What the shell needs to know: the session's status, and whether this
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
    status: state.phase,
    // The screen the machine actually reached, passed in rather than
    // recomputed: `screenFor(status)` cannot tell a preview from a setup,
    // and `screenOf` needs `starting`, which only the screen has.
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
 * retry set at the intro — and both are requests that must not repeat. The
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

/**
 * The confirm screen, given what the screen already holds.
 *
 * It reads three things off `config` — the type names, the length's name —
 * and a component that took them as six props would just be the same
 * lookups one level up.
 */
function PreviewPane({
  state,
  config,
  choice,
  setChoice,
  onStart,
  backLabel,
  onBack,
}: {
  state: QuizV2State;
  config: QuizV2Config | null;
  choice: SetupChoice;
  setChoice: React.Dispatch<React.SetStateAction<SetupChoice>>;
  onStart: () => void;
  backLabel?: string;
  onBack?: () => void;
}) {
  if (!state.session) return null;
  // The SESSION's length, not the picker's. They match for a quiz built
  // from Setup and differ for one built anywhere else — a quick review is
  // `quick` however the picker was left — and a preview describing a quiz
  // other than the one that was built is the one thing it must not do.
  const lengthName = config?.lengths.find(
    (l) => l.key === (state.session!.length || choice.length),
  )?.name;
  return (
    <QuizV2Preview
      session={state.session}
      // The PLAN's slots while the questions are still being written
      // (handoff §10.3): Session start says what the quiz will be, and
      // counting only what has arrived would have it say "2 questions" and
      // then change its mind as the student read it.
      items={plannedOr(state)}
      concepts={state.concepts}
      types={config?.types}
      lengthName={lengthName}
      stopwatchOn={choice.stopwatchOn}
      onStopwatchChange={(on) => setChoice((c) => ({ ...c, stopwatchOn: on }))}
      onStart={onStart}
      backLabel={backLabel}
      onBack={onBack}
    />
  );
}

/**
 * §9.3's intro, with the round it offers.
 *
 * Its own component for the same reason `SessionPane` is: the mapping from
 * the server's item IDS back to the loaded items is the one piece of logic
 * here, and it belongs next to the screen that needs it rather than inside
 * an already-long render.
 */
function RetryPane({
  state,
  dispatch,
  onReviewQueue,
}: {
  state: QuizV2State;
  dispatch: React.Dispatch<QuizV2Event>;
  onReviewQueue: () => void;
}) {
  const offered = state.retry;
  return (
    <QuizV2RetryIntro
      count={offered?.items.length ?? 0}
      savedToReview={offered?.savedToReview ?? 0}
      missed={offered?.missed}
      moreSaved={offered?.moreSaved}
      starting={offered === null}
      // The new versions came back with the offer (§9.3), so starting the
      // round is not another generation and not another request.
      onStart={() => dispatch({ type: "retry/start", items: offered?.items ?? [] })}
      onSkip={() => dispatch({ type: "retry/skipped" })}
      onReviewQueue={onReviewQueue}
    />
  );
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
  // Whether the config fetch ANSWERED and failed, as opposed to not having
  // answered yet. Both look like `config === null`, and only one of them
  // is something to tell the student about.
  const [configFailed, setConfigFailed] = React.useState(false);
  const [concepts, setConcepts] = React.useState<Parameters<typeof QuizV2Setup>[0]["concepts"]>([]);
  const [choice, setChoice] = React.useState<SetupChoice>(EMPTY_CHOICE);
  const [leaving, setLeaving] = React.useState(false);
  // §6.8: Practice from your files, in front of the picker. Local to the
  // screen because nothing about it is session state — no session exists
  // until the student has chosen a paper and we have read it.
  const [files, setFiles] = React.useState(false);
  // Browse or configure (§9.1). A student who arrived naming a concept has
  // already browsed somewhere else, so they go straight to Setup; one who
  // opened /quiz with nothing in hand gets the Builder.
  const [browsing, setBrowsing] = React.useState<boolean | null>(null);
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

  // Setup's data. One trip: §7's `/config` carries everything the screen
  // needs to draw itself, so the picker is never half-rendered.
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    setConfigFailed(false);
    void (async () => {
      try {
        const [cfg, setup] = await Promise.all([
          fetchQuizV2Config(userId),
          fetchQuizV2Setup(userId, { courseId }),
        ]);
        if (!live) return;
        setConfig(cfg);
        setConcepts(setup.concepts ?? []);
        setChoice((c) => {
          // "Best for next exam" needs an exam. A course whose outline has
          // none starts on the generic exam mix instead (frame `s-noexam`).
          const preset = c.types.length || hasExam(setup.concepts ?? [])
            ? c.preset
            : NO_EXAM_PRESET;
          return {
            ...c,
            preset,
            types: c.types.length
              ? c.types
              : (cfg.presets.find((p) => p.key === preset)?.types ?? []),
            concepts: c.concepts.length ? c.concepts : entry.concepts,
          };
        });
      } catch {
        // Setup with no config is a screen a student cannot use. The error
        // state below says so rather than rendering an empty picker.
        //
        // `configFailed` and not `config === null`, because null is also
        // what "the request is still in flight" looks like: treating the
        // two as one showed every student who opened /quiz an error that
        // said the quiz had been removed, before the first fetch had even
        // answered.
        if (live) {
          setConfig(null);
          setConfigFailed(true);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [userId, courseId, entry.concepts]);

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

  const start = React.useCallback(
    (sourceSetId?: string, reviewConcepts?: string[], stopwatchOn?: boolean) =>
      open({
        course_id: courseId,
        ...quizRequest(choice, entry.entry, sourceSetId, reviewConcepts, stopwatchOn),
      }),
    [open, courseId, entry.entry, choice],
  );

  /**
   * Try again, from the error screen.
   *
   * On a session's own page the choices that built it are not in this
   * component any more — they were made on Setup, a navigation ago — so the
   * quiz is rebuilt from what the failed session recorded about itself.
   */
  const retry = React.useCallback(() => {
    const failed = state.session;
    if (!failed) return start();
    return open({
      course_id: failed.course_id,
      entry: failed.entry,
      length: failed.length,
      preset: failed.preset,
      types: failed.types,
      concepts: failed.plan?.concepts ?? [],
      stopwatch_on: failed.stopwatch_on,
    });
  }, [state.session, start, open]);

  // The questions arrive after the session does; keep listening while they
  // are being written.
  useQuizV2Generation(userId, state, dispatch);
  // §9.2: the answer being written is kept, so a refresh restores it.
  useQuizV2DraftAutosave(userId, state, dispatch);

  // §9.1: "Start quiz" on the hub's Up next card skips Setup. The student
  // already chose there, so asking them again on a screen they did not ask
  // for would be the app making them repeat themselves.
  //
  // Guarded on `started` rather than on the machine's state: generation
  // takes ten seconds, and without a latch a re-render during it would
  // build a second quiz and spend a second slot of the day's twenty.
  const started = React.useRef(false);
  React.useEffect(() => {
    if (!entry.start || entry.sessionId || !config || started.current) return;
    started.current = true;
    void start();
  }, [entry.start, entry.sessionId, config, start]);

  /**
   * §9.3: ask what the retry round would be, once the main one is over.
   *
   * Asked rather than assumed, because the SERVER decides it: which five of
   * the misses are worth re-asking, whether an isomorph exists for each,
   * and how many concepts go to the review queue instead. A client that
   * guessed would promise a round the backend will not serve.
   */
  useOncePerSession(state, "retry-intro", Boolean(userId), (id) => {
    void (async () => {
      try {
        const set = await fetchQuizV2RetrySet(userId!, id);
        dispatch({
          type: "retry/offered",
          items: set.items,
          savedToReview: set.saved_to_quick_review,
          missed: set.missed,
          moreSaved: set.more_saved,
        });
      } catch {
        // Nothing to offer is a real answer, and the intro says so. A
        // student is not held on a screen because one request failed.
        dispatch({ type: "retry/offered", items: [], savedToReview: 0 });
      }
    })();
  });

  /**
   * §7: finalise the session once the student reaches the end.
   *
   * The evidence and the XP were already written one answer at a time — a
   * quiz abandoned at question eleven still taught the learning system
   * eleven things. What `complete` adds is the things that only exist for a
   * FINISHED session: the streak, the completion achievements, and the
   * session's own final score.
   *
   * Claimed once. The server is idempotent about it (§7's claim-once), but
   * a screen that re-posts on every render would be asking it to prove that
   * on every render.
   */
  const [score, setScore] = React.useState<QuizV2SummaryPayload["score"] | null>(null);
  // §19.3.6's "What next". The server decides which exits this result
  // earned — the concept that fell furthest, whether anything is due —
  // because every one of those is a learner-model question.
  const [handoffs, setHandoffs] = React.useState<QuizV2SummaryHandoff[]>([]);
  useOncePerSession(state, "summary", Boolean(userId), (id) => {
    void (async () => {
      try {
        const finished = await completeQuizV2Session(userId!, id);
        setScore(finished.score);
        setHandoffs(finished.handoffs ?? []);
        dispatch({ type: "session/finished", session: finished.session, items: finished.items });
      } catch {
        // A failed finalise costs a streak and the summary's detail, not
        // the screen: it is drawn from what this sitting holds.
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

  const begin = React.useCallback(async () => {
    if (!userId || !state.sessionId) return;
    if (state.items.length === 0) {
      // Start was pressed before the first question exists. Show the
      // building screen; the effect below starts the clock when one does.
      dispatch({ type: "session/wait" });
      return;
    }
    try {
      // The stopwatch choice rides the start call, which is the only
      // request that can still set it: after this the session is in
      // progress and its clock is running one way or the other.
      await startQuizV2Session(userId, state.sessionId, choice.stopwatchOn);
      dispatch({ type: "session/start" });
    } catch (err) {
      refuse(err);
    }
  }, [userId, state.sessionId, state.items.length, choice.stopwatchOn, refuse]);

  // The student pressed Start and has been waiting for the first question.
  // It exists now, so start — once: the latch is what stops a re-render
  // during the request from starting the clock twice.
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
        time_ms: state.perItemMs[item.id] ?? 0,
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

  // §9.5: the clock. Owned here rather than in the session screen because
  // the heartbeat needs the session id, and because a clock that unmounted
  // with the question would restart on every one.
  const watch = useQuizV2Stopwatch({
    on: state.session?.stopwatch_on !== false,
    running: state.phase === "answering" || state.phase === "feedback",
    itemId: item?.id ?? null,
    bankedMs: state.session?.elapsed_ms ?? 0,
    onTick: (elapsedMs, itemMs) =>
      dispatch({ type: "stopwatch/tick", elapsedMs, itemMs }),
    onBeat: (beat) => {
      if (!userId || !state.sessionId) return;
      void sendQuizV2Stopwatch(userId, state.sessionId, {
        elapsed_ms: beat.elapsedMs,
        per_item: beat.perItem,
        paused: beat.paused,
      }).catch(() => undefined);
    },
  });

  // The MACHINE's phase, which the session load sets from the server's
  // status. Not a local flag: a student who reloads mid-generation must
  // land where the session actually is.
  // A session's own page (or the hub's "Start quiz", which skips Setup)
  // has nothing to show until the session has been read.
  const screen = screenOf(state, isOpening(entry, starting));
  // Hoisted: four screens offer the same Back, and computing it four times
  // was four chances for them to disagree about where it goes.
  const backLabel = back?.label;
  const onBack = back ? () => router.push(back.href) : undefined;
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
    router.push(back?.href ?? "/study");
  };
  const reconfigure = () => router.refresh();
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
  // Browsing is the default only when nothing was asked for. `browsing`
  // starts null so a link's concepts, which arrive one render later, still
  // decide it.
  const showBuilder = browseByDefault(browsing, entry.concepts, choice.concepts);

  if (!config && screen === "setup") {
    // Not an error until the request has answered. `/config` and `/setup`
    // take a moment on a cold load, and for that moment this branch told
    // every student that the quiz they had not asked for yet could not be
    // found — a dead end on the first screen of the feature, cleared only
    // by pressing the button that reloads the page.
    return configFailed ? (
      <QuizV2Root errorCode="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={reconfigure} onSetup={reconfigure} />
    ) : (
      <QuizV2Root>
        <p role="status" className="text-md text-text-muted" data-testid="quiz-v2-setup-loading">
          Getting your concepts…
        </p>
      </QuizV2Root>
    );
  }

  return (
    <QuizV2Root {...shellProps(state, () => void retry(), reconfigure, screen)}>
      {screen === "setup" && (
        <SetupPane
          files={files}
          reviews={entry.reviews}
          onStartReview={(conceptIds) => void start(undefined, conceptIds)}
          config={config}
          userId={userId}
          courseId={courseId}
          concepts={concepts}
          choice={choice}
          setChoice={setChoice}
          browsing={showBuilder}
          setBrowsing={setBrowsing}
          onStart={() => void start()}
          onStartFromFiles={(setId, options) => void start(setId, undefined, options?.stopwatchOn)}
          onFilesBack={() => setFiles(false)}
          onOpenSession={(sessionId) => router.push(sessionHref(sessionId, params))}
          onFiles={() => setFiles(true)}
          onReviews={() => router.push("/quiz?from=hub&reviews=1")}
          starting={starting}
          backLabel={backLabel}
          onBack={onBack}
        />
      )}

      {screen === "preview" && state.session && (
        <PreviewPane
          state={state}
          config={config}
          choice={choice}
          setChoice={setChoice}
          onStart={begin}
          backLabel={backLabel}
          onBack={onBack}
        />
      )}

      {screen === "retry-intro" && (
        <RetryPane state={state} dispatch={dispatch} onReviewQueue={() => router.push("/study")} />
      )}

      <BuildingPane screen={screen} state={state} onLeave={() => setLeaving(true)} />

      {screen === "session" && item && (
        <SessionPane
          userId={userId}
          item={item}
          state={state}
          dispatch={dispatch}
          onCheck={check}
          onHint={hint}
          onLeave={() => setLeaving(true)}
          watch={watch}
          typeName={typeNameOf(config, item.type)}
          checking={checking}
          refusal={refusal}
          onRefusal={setRefusal}
          onRefused={refuse}
        />
      )}

      {screen === "summary" && state.session && (
        <FinishPane
          state={state}
          types={config?.types}
          score={score}
          handoffs={summaryCtas}
          onHub={() => router.push(studyVisible ? hubAfter(state.sessionId) : "/dashboard")}
          onRunAgain={retry}
        />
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
    </QuizV2Root>
  );
}
