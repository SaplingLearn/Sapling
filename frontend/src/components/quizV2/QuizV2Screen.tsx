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
import { initialState, reduce } from "@/lib/quizV2/machine";
import type { QuizV2Config, QuizV2Wager } from "@/lib/quizV2/types";

import { QuizV2Loading } from "./QuizV2Loading";
import { QuizV2Root, backFrom, screenOf } from "./QuizV2Root";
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

export function QuizV2Screen() {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useUser();
  const [state, dispatch] = React.useReducer(reduce, initialState);
  const [config, setConfig] = React.useState<QuizV2Config | null>(null);
  const [concepts, setConcepts] = React.useState<Parameters<typeof QuizV2Setup>[0]["concepts"]>([]);
  const [choice, setChoice] = React.useState<SetupChoice>(EMPTY_CHOICE);
  const [leaving, setLeaving] = React.useState(false);
  const [starting, setStarting] = React.useState(false);

  const from = params.get("from");
  const back = backFrom(from);
  const courseId = params.get("course");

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
          concepts: c.concepts.length ? c.concepts : (params.get("concept") ? [params.get("concept")!] : []),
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
  }, [userId, courseId, params]);

  const start = React.useCallback(async () => {
    if (!userId || starting) return;
    setStarting(true);
    try {
      for await (const frame of generateQuizV2Session(userId, {
        course_id: courseId,
        entry: from ?? "builder",
        length: choice.length,
        preset: choice.preset,
        types: choice.types,
        concepts: choice.concepts,
        stopwatch_on: choice.stopwatchOn,
        prereq_warmups: choice.prereqWarmups,
      })) {
        if (frame.event === "status") {
          dispatch({ type: "generation/step", step: frame.step ?? "", detail: frame.detail ?? "" });
        } else if (frame.event === "tip" && frame.text) {
          dispatch({ type: "generation/tip", text: frame.text });
        } else if (frame.event === "ready" && frame.session_id) {
          dispatch({
            type: "generation/ready",
            sessionId: frame.session_id,
            short: Boolean(frame.short),
          });
          const view = await fetchQuizV2Session(userId, frame.session_id);
          dispatch({ type: "session/loaded", view });
          await startQuizV2Session(userId, frame.session_id);
          dispatch({ type: "session/start" });
        } else if (frame.event === "error") {
          dispatch({
            type: "generation/error",
            code: frame.code ?? "QUIZ_V2_GENERATION_FAILED",
            retryable: Boolean(frame.retryable),
          });
        }
      }
    } catch {
      // A thrown fetch is the network, not the pipeline: retryable, and
      // the rate-limit slot was never spent.
      dispatch({ type: "generation/error", code: "QUIZ_V2_GENERATION_FAILED", retryable: true });
    } finally {
      setStarting(false);
    }
  }, [userId, starting, courseId, from, choice]);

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

  if (!config && screen === "setup") {
    return <QuizV2Root errorCode="QUIZ_V2_SESSION_NOT_FOUND" onSetup={() => router.refresh()} />;
  }

  return (
    <QuizV2Root
      status={state.phase}
      errorCode={state.error?.code ?? null}
      onRetry={state.error?.retryable ? start : undefined}
      onSetup={() => router.refresh()}
    >
      {screen === "setup" && config && (
        <QuizV2Setup
          config={config}
          concepts={concepts}
          value={choice}
          onChange={setChoice}
          onStart={start}
          starting={starting}
          backLabel={back?.label}
          onBack={back ? () => router.push(back.href) : undefined}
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
        <QuizV2Session
          state={state}
          dispatch={dispatch}
          onCheck={check}
          onHint={hint}
          onSkip={() => {
            if (userId && item) {
              void skipQuizV2Item(userId, item.id, {
                hints_taken: state.hints.length,
                last_position: state.index,
              });
            }
            dispatch({ type: "item/skipped" });
          }}
          onTryAgain={() => dispatch({ type: "attempt/again" })}
          onSelfAssess={(gotIt) => {
            if (userId && item) void selfAssessQuizV2Item(userId, item.id, gotIt);
          }}
          onReport={() => {
            if (userId && item) void reportQuizV2Item(userId, item.id, { reason: "other" });
          }}
          onNext={() => dispatch({ type: "item/next" })}
          onLeave={() => setLeaving(true)}
          typeName={config?.types.find((t) => t.key === item.type)?.name}
        />
      )}

      {screen === "summary" && state.sessionId && (
        <QuizV2Summary
          session={{ id: state.sessionId, budget_ms: 0 } as never}
          items={state.items}
          onHub={() => router.push("/study")}
        />
      )}

      {leaving && (
        <QuizV2LeaveDialog
          onLeave={() => router.push(back?.href ?? "/study")}
          onStay={() => setLeaving(false)}
        />
      )}
    </QuizV2Root>
  );
}
