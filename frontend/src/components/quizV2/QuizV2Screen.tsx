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
import {
  answerQuizV2Item,
  fetchQuizV2Config,
  fetchQuizV2Session,
  fetchQuizV2Setup,
  generateQuizV2Session,
  newClientRequestId,
  reportQuizV2Item,
  selfAssessQuizV2Item,
  skipQuizV2Item,
  startQuizV2Session,
} from "@/lib/quizV2/api";
import { fetchQuizV2Hint } from "@/lib/quizV2/api";
import { frameEvent, initialState, reduce } from "@/lib/quizV2/machine";
import type { QuizV2Event, QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2Config, QuizV2Item, QuizV2Wager } from "@/lib/quizV2/types";

import { QuizV2Builder } from "./builder/QuizV2Builder";
import { QuizV2Loading } from "./QuizV2Loading";
import { QuizV2Preview } from "./QuizV2Preview";
import { readEntry } from "@/lib/quizV2/entry";
import { QuizV2Root, screenOf } from "./QuizV2Root";
import { QuizV2Session } from "./QuizV2Session";
import { QuizV2Setup } from "./QuizV2Setup";
import type { SetupChoice } from "./QuizV2Setup";
import { QuizV2LeaveDialog } from "./QuizV2States";
import { QuizV2Summary } from "./QuizV2Summary";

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
  typeName,
}: {
  userId: string | null;
  item: QuizV2Item;
  state: QuizV2State;
  dispatch: React.Dispatch<QuizV2Event>;
  onCheck: () => void;
  onHint: () => void;
  onLeave: () => void;
  typeName?: string;
}) {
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
          });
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
      typeName={typeName}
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
  onMap,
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
  onMap: () => void;
}) {
  if (browsing) {
    return (
      <QuizV2Builder
        concepts={concepts}
        selected={choice.concepts}
        onSelected={(update) => setChoice((c) => ({ ...c, concepts: update(c.concepts) }))}
        onSetUp={() => setBrowsing(false)}
        backLabel={backLabel}
        onBack={onBack}
        onMap={onMap}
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
    />
  );
}

export function QuizV2Screen() {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useUser();
  const [state, dispatch] = React.useReducer(reduce, initialState);
  const [config, setConfig] = React.useState<QuizV2Config | null>(null);
  const [concepts, setConcepts] = React.useState<Parameters<typeof QuizV2Setup>[0]["concepts"]>([]);
  const [choice, setChoice] = React.useState<SetupChoice>(EMPTY_CHOICE);
  const [leaving, setLeaving] = React.useState(false);
  // Browse or configure (§9.1). A student who arrived naming a concept has
  // already browsed somewhere else, so they go straight to Setup; one who
  // opened /quiz with nothing in hand gets the Builder.
  const [browsing, setBrowsing] = React.useState<boolean | null>(null);
  const [starting, setStarting] = React.useState(false);

  // The one read of the URL (§9.1). Memoised on the query string, so the
  // effects below depend on a value that changes when the link changes and
  // not on every render.
  const entry = React.useMemo(() => readEntry(params), [params]);
  const { back, courseId } = entry;

  // Setup's data. One trip: §7's `/config` carries everything the screen
  // needs to draw itself, so the picker is never half-rendered.
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    void (async () => {
      try {
        const [cfg, setup] = await Promise.all([
          fetchQuizV2Config(userId),
          fetchQuizV2Setup(userId, { courseId }),
        ]);
        if (!live) return;
        setConfig(cfg);
        setConcepts(setup.concepts ?? []);
        setChoice((c) => ({
          ...c,
          types: c.types.length
            ? c.types
            : (cfg.presets.find((p) => p.key === c.preset)?.types ?? []),
          concepts: c.concepts.length ? c.concepts : entry.concepts,
        }));
      } catch {
        // Setup with no config is a screen a student cannot use. The error
        // state below says so rather than rendering an empty picker.
        if (live) setConfig(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [userId, courseId, entry.concepts]);

  const start = React.useCallback(async () => {
    if (!userId || starting) return;
    setStarting(true);
    try {
      for await (const frame of generateQuizV2Session(userId, {
        course_id: courseId,
        entry: entry.entry,
        length: choice.length,
        preset: choice.preset,
        types: choice.types,
        concepts: choice.concepts,
        stopwatch_on: choice.stopwatchOn,
        prereq_warmups: choice.prereqWarmups,
      })) {
        const event = frameEvent(frame);
        if (event) dispatch(event);
        if (frame.event === "ready" && frame.session_id) {
          dispatch({
            type: "generation/ready",
            sessionId: frame.session_id,
            short: Boolean(frame.short),
          });
          // Loaded, NOT started: `session/loaded` lands on the preview
          // (§9.1), and the clock begins only when the student confirms.
          const view = await fetchQuizV2Session(userId, frame.session_id);
          dispatch({ type: "session/loaded", view });
        }
      }
    } catch {
      // A thrown fetch is the network, not the pipeline: retryable, and
      // the rate-limit slot was never spent.
      dispatch({ type: "generation/error", code: "QUIZ_V2_GENERATION_FAILED", retryable: true });
    } finally {
      setStarting(false);
    }
  }, [userId, starting, courseId, entry.entry, choice]);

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
    // The stopwatch choice rides the start call, which is the only request
    // that can still set it: after this the session is in progress and its
    // clock is running one way or the other.
    await startQuizV2Session(userId, state.sessionId, choice.stopwatchOn);
    dispatch({ type: "session/start" });
  }, [userId, state.sessionId, choice.stopwatchOn]);

  const item = state.items[state.index] ?? null;

  const check = React.useCallback(async () => {
    if (!userId || !item || !state.sessionId) return;
    const result = await answerQuizV2Item(userId, item.id, {
      round: state.round,
      attempt: state.attempt,
      answer: state.draft ?? {},
      wager: state.wager as QuizV2Wager | null,
      hints_used: state.hints.length,
      time_ms: state.perItemMs[item.id] ?? 0,
      client_request_id: newClientRequestId(),
    });
    dispatch({ type: "answer/graded", result });
    // `state`, not a handful of its fields: this sends hints_used and
    // time_ms too, and a stale closure would report the wrong ones on
    // every answer after the first hint.
  }, [userId, item, state]);

  const hint = React.useCallback(async () => {
    if (!userId || !item) return;
    // The next rung: §19.3 numbers them from one, and the ladder
    // refuses a rung the student has not earned.
    const received = await fetchQuizV2Hint(userId, item.id, state.hints.length + 1);
    dispatch({ type: "hint/received", hint: received });
  }, [userId, item, state.hints.length]);

  // The MACHINE's phase, which the session load sets from the server's
  // status. Not a local flag: a student who reloads mid-generation must
  // land where the session actually is.
  const screen = screenOf(state, starting);
  // Hoisted: four screens offer the same Back, and computing it four times
  // was four chances for them to disagree about where it goes.
  const backLabel = back?.label;
  const onBack = back ? () => router.push(back.href) : undefined;
  const leaveTo = () => router.push(back?.href ?? "/study");
  const reconfigure = () => router.refresh();
  // Browsing is the default only when nothing was asked for. `browsing`
  // starts null so a link's concepts, which arrive one render later, still
  // decide it.
  const showBuilder = browseByDefault(browsing, entry.concepts, choice.concepts);

  if (!config && screen === "setup") {
    return <QuizV2Root errorCode="QUIZ_V2_SESSION_NOT_FOUND" onSetup={reconfigure} />;
  }

  return (
    <QuizV2Root
      status={state.phase}
      errorCode={state.error?.code ?? null}
      onRetry={state.error?.retryable ? start : undefined}
      onSetup={reconfigure}
    >
      {screen === "setup" && config && (
        <PickPane
          config={config}
          concepts={concepts}
          choice={choice}
          setChoice={setChoice}
          browsing={showBuilder}
          setBrowsing={setBrowsing}
          onStart={start}
          starting={starting}
          backLabel={backLabel}
          onBack={onBack}
          onMap={() => router.push("/dashboard")}
        />
      )}

      {screen === "preview" && state.session && (
        <QuizV2Preview
          session={state.session}
          items={state.items}
          concepts={state.concepts}
          types={config?.types}
          lengthName={config?.lengths.find((l) => l.key === choice.length)?.name}
          stopwatchOn={choice.stopwatchOn}
          onStopwatchChange={(on) => setChoice((c) => ({ ...c, stopwatchOn: on }))}
          onStart={begin}
          backLabel={backLabel}
          onBack={onBack}
        />
      )}

      {screen === "loading" && (
        <QuizV2Loading
          step={state.step}
          detail={state.stepDetail}
          tips={state.tips.map((text) => ({ tag: "Tip", text }))}
          onLeave={() => setLeaving(true)}
        />
      )}

      {screen === "session" && item && (
        <SessionPane
          userId={userId}
          item={item}
          state={state}
          dispatch={dispatch}
          onCheck={check}
          onHint={hint}
          onLeave={() => setLeaving(true)}
          typeName={typeNameOf(config, item.type)}
        />
      )}

      {screen === "summary" && state.session && (
        <QuizV2Summary
          session={state.session}
          items={state.items}
          mastery={state.mastery}
          onHub={() => router.push("/study")}
        />
      )}

      {leaving && (
        <QuizV2LeaveDialog
          onLeave={leaveTo}
          onStay={() => setLeaving(false)}
        />
      )}
    </QuizV2Root>
  );
}
