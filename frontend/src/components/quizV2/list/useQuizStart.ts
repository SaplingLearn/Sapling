"use client";

/**
 * Opening a quiz from the Quizzes page: every start on it (the green block,
 * the setup dialog, the Advanced panel, a quick review, Copy an exam) ends in
 * `open`, which makes one `POST /sessions` and goes to the session's own URL
 * (§3.6). A session has its own page, so nothing here follows a generation.
 *
 * And `?start=1`: the quiz is opened on arrival with the page's defaults,
 * once, however often the page re-renders.
 */

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { createQuizV2Session } from "@/lib/quizV2/api";
import type { QuizV2Entry } from "@/lib/quizV2/entry";
import { creationFailure } from "@/lib/quizV2/refusals";
import type { QuizV2GenerateRequest } from "@/lib/quizV2/types";

import {
  defaultLength,
  defaultPreset,
  defaultSubject,
  newSessionHref,
  questionsIn,
  quizRequest,
  subjectConcepts,
  subjectOptions,
  subjectPurpose,
} from "../launcher/launcherModel";
import type { LauncherSetup } from "../launcher/useLauncherData";

/** Which of the page's buttons a quiz is being opened from. */
export type StartKind = "auto" | "simple" | "review" | "advanced" | "twin";

export interface Failure {
  code: string;
  retryable: boolean;
  /** What was asked for, so Try again asks for the same quiz. */
  kind: StartKind;
  body: QuizV2GenerateRequest;
}

export interface QuizStart {
  starting: StartKind | null;
  failure: Failure | null;
  /** False while `?start=1` is still being followed. */
  arrived: boolean;
  open: (kind: StartKind, body: QuizV2GenerateRequest) => void;
  retry: () => void;
  dismiss: () => void;
}

export function useQuizStart(opts: {
  userId: string;
  courseId: string | null;
  entry: QuizV2Entry;
  setup: LauncherSetup;
  /** Where the session's way back (`?from=`/`?return=`) is read from: the
   *  page's own query unless a surface outside `/quiz` names its own (the
   *  Study page's Adjust dialog). */
  back?: URLSearchParams;
  /** How the page leaves for the session: `/quiz` replaces itself; the Study
   *  page pushes, through its fade. */
  navigate?: (href: string) => void;
}): QuizStart {
  const { userId, courseId, entry, setup, navigate } = opts;
  const router = useRouter();
  const pageParams = useSearchParams();
  const params = opts.back ?? pageParams;
  const [starting, setStarting] = React.useState<StartKind | null>(null);
  const [failure, setFailure] = React.useState<Failure | null>(null);
  // `?start=1`: nothing of the page is drawn until the quiz has been asked
  // for, or it turns out there is nothing to ask for.
  const [arrived, setArrived] = React.useState(!entry.start);

  // A generation is one of the twenty a student's day allows (§6.7), so one
  // request at a time, held by a ref: two presses in one frame both see the
  // same `starting` state.
  const inFlight = React.useRef(false);
  const open = React.useCallback(
    async (kind: StartKind, body: QuizV2GenerateRequest) => {
      if (!userId || inFlight.current) return;
      inFlight.current = true;
      setStarting(kind);
      setFailure(null);
      try {
        const created = await createQuizV2Session(userId, body);
        // Still in flight: this page is on its way out, and a button that
        // woke up again for a moment would build a second quiz.
        const href = newSessionHref(created.session_id, params, courseId);
        if (navigate) navigate(href);
        else router.replace(href);
      } catch (err) {
        inFlight.current = false;
        setFailure({ ...creationFailure(err), kind, body });
        setStarting(null);
        setArrived(true);
      }
    },
    [userId, router, params, courseId, navigate],
  );

  // `?start=1` is acted on once, however often the page re-renders.
  const autoStarted = React.useRef(false);
  React.useEffect(() => {
    if (!entry.start || autoStarted.current || setup.status !== "ready" || !setup.config) return;
    autoStarted.current = true;
    const config = setup.config;
    const length = defaultLength(config);
    const offered = subjectOptions(setup.tiles, entry.concepts, Boolean(courseId));
    const subject = defaultSubject(offered);
    const concepts = subjectConcepts(subject, setup.tiles, entry.concepts, questionsIn(config, length));
    if (concepts.length === 0) {
      // Nothing to build a quiz on: the page says so, with its ways out.
      setArrived(true);
      return;
    }
    void open(
      "auto",
      quizRequest(config, {
        courseId,
        entry: entry.entry,
        concepts,
        length,
        preset: defaultPreset(config, setup.tiles),
        purpose: subjectPurpose(subject, offered[0]?.label ?? ""),
      }),
    );
  }, [entry, setup.status, setup.config, setup.tiles, courseId, open]);

  return {
    starting,
    failure,
    arrived,
    open: (kind, body) => void open(kind, body),
    retry: () => {
      if (failure) void open(failure.kind, failure.body);
    },
    dismiss: () => setFailure(null),
  };
}
