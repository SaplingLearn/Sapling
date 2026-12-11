"use client";

/**
 * The Quiz tool's reads and its start, for the hub's bar (setup/quiz.tsx
 * `useStart`) and its Change dialog (./QuizSetupDialog.tsx) alike.
 *
 * **One read, shared.** The bar's chips need the quiz config (a length's
 * question count, a style's name) the moment the hub draws, and the dialog
 * needs the same config and the course's concepts. So `/config` and `/setup`
 * are read once per course into a small module store that both read: the
 * dialog opens on what the bar has already read, and refreshes it behind.
 * `quizChips` reads the store too (a chip's count is the config's, never a
 * number written here), and every hook below subscribes to it, so the bar
 * draws again when the read lands.
 *
 * **One start.** Every start ends in quizV2/list/useQuizStart.ts's `open`:
 * one `POST /sessions` behind its in-flight lock, then the session's page
 * through the hub's fade, its way back the hub (`from=link`, `return=` the
 * hub) and its entry what that link would record (`hub_up_next`).
 */

import React from "react";

import { fetchQuizV2Config, fetchQuizV2Setup } from "@/lib/quizV2/api";
import { readEntry, type QuizV2Entry } from "@/lib/quizV2/entry";
import type { QuizV2ConceptTile, QuizV2Config } from "@/lib/quizV2/types";

import { errorFor } from "../../quizV2/QuizV2States";
import type { LauncherSetup } from "../../quizV2/launcher/useLauncherData";
import { useQuizStart, type QuizStart } from "../../quizV2/list/useQuizStart";
import { quizBody, resolveQuiz, type QuizSettings } from "./quizModel";
import type { ToolContext, ToolStart } from "./types";

// ── the shared read ─────────────────────────────────────────────────────────

export interface QuizToolData {
  status: LauncherSetup["status"];
  config: QuizV2Config | null;
  tiles: QuizV2ConceptTile[];
}

const EMPTY: QuizToolData = { status: "loading", config: null, tiles: [] };
const entries = new Map<string, QuizToolData>();
const inflight = new Set<string>();
const listeners = new Set<() => void>();

const keyOf = (userId: string, courseId: string) => `${userId}\u0000${courseId}`;
const emit = () => listeners.forEach((l) => l());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Read (or read again) one course's config and concepts. What was read
 *  stays on screen while it is read again; a failed re-read keeps it. */
function load(userId: string, courseId: string): void {
  const key = keyOf(userId, courseId);
  if (inflight.has(key)) return;
  inflight.add(key);
  const prev = entries.get(key);
  if (!prev || prev.status === "failed") {
    entries.set(key, EMPTY);
    emit();
  }
  void Promise.all([fetchQuizV2Config(userId), fetchQuizV2Setup(userId, { courseId })])
    .then(([config, setup]) => {
      entries.set(key, { status: "ready", config, tiles: setup.concepts ?? [] });
    })
    .catch(() => {
      if (entries.get(key)?.status !== "ready") entries.set(key, { status: "failed", config: null, tiles: [] });
    })
    .finally(() => {
      inflight.delete(key);
      emit();
    });
}

/** What has been read for a course, or null. The bar's chips read it. */
export function cachedQuizData(userId: string, courseId: string): QuizToolData | null {
  const found = entries.get(keyOf(userId, courseId));
  return found && found.status === "ready" ? found : null;
}

/** Tests only: forget every read. */
export function resetQuizToolData(): void {
  entries.clear();
  inflight.clear();
}

/** The course's quiz config and concepts, read when `enabled` first holds
 *  on this course (and once more per mount, to stay current). */
export function useQuizToolData(userId: string, courseId: string, enabled: boolean): LauncherSetup {
  const key = keyOf(userId, courseId);
  const data = React.useSyncExternalStore(
    subscribe,
    () => entries.get(key) ?? EMPTY,
    () => EMPTY,
  );
  React.useEffect(() => {
    if (enabled && userId && courseId) load(userId, courseId);
  }, [enabled, userId, courseId]);
  const reload = React.useCallback(() => {
    if (userId && courseId) load(userId, courseId);
  }, [userId, courseId]);
  return { ...data, reload };
}

// ── the start ───────────────────────────────────────────────────────────────

export interface QuizLaunch {
  data: LauncherSetup;
  entry: QuizV2Entry;
  start: QuizStart;
}

/** The reads and the one start, wired to the hub's way back and its fade.
 *  `onCreated` runs as the session's page is gone to (the dialog keeps the
 *  settings the quiz was started with). */
export function useQuizLaunch(ctx: ToolContext, enabled: boolean, onCreated?: () => void): QuizLaunch {
  const { userId, courseId, returnTo, onNavigate } = ctx;
  const data = useQuizToolData(userId, courseId, enabled);
  const back = React.useMemo(() => new URLSearchParams({ from: "link", return: returnTo }), [returnTo]);
  const entry = React.useMemo(
    () => readEntry(new URLSearchParams({ course: courseId, from: "link", return: returnTo })),
    [courseId, returnTo],
  );
  const created = React.useRef(onCreated);
  React.useEffect(() => {
    created.current = onCreated;
  });
  const navigate = React.useCallback(
    (href: string) => {
      created.current?.();
      onNavigate(href);
    },
    [onNavigate],
  );
  const start = useQuizStart({ userId, courseId, entry, setup: data, back, navigate });
  return { data, entry, start };
}

/** A failed start, in words: the error screen's title and sentence. */
export function failureWords(code: string | null): string {
  const error = errorFor(code);
  return `${error.title}. ${error.body}`;
}

const SETUP_FAILED = failureWords("QUIZ_V2_SETUP_UNAVAILABLE");

/**
 * The hub bar's Start: the saved settings, as one `POST /sessions`.
 *
 * Pressed before the config and concepts have been read, it waits for them
 * and then starts (the button reads busy meanwhile). Why it cannot start
 * (no concepts yet, an empty pick, a custom mix of one type) is its `error`
 * as soon as that is known, so the bar can say it before the press.
 */
export function useQuizToolStart(settings: QuizSettings, ctx: ToolContext): ToolStart {
  const { data, entry, start } = useQuizLaunch(ctx, true);
  const [pending, setPending] = React.useState(false);
  const config = data.status === "ready" ? data.config : null;
  const resolved = config ? resolveQuiz(settings, ctx, config, data.tiles) : null;

  const fire = () => {
    if (!config || !resolved || resolved.blocked) return;
    start.open("simple", quizBody(resolved, config, { courseId: ctx.courseId, entry: entry.entry }));
  };
  const fireRef = React.useRef(fire);
  React.useEffect(() => {
    fireRef.current = fire;
  });

  // A press that came before the read: acted on once the read lands.
  React.useEffect(() => {
    if (!pending || data.status === "loading") return;
    setPending(false);
    if (data.status === "ready") fireRef.current();
  }, [pending, data.status]);

  const busy = pending || start.starting !== null;
  const error = resolved?.blocked
    ?? (start.failure ? failureWords(start.failure.code) : null)
    ?? (data.status === "failed" ? SETUP_FAILED : null);

  return {
    busy,
    error,
    start: () => {
      if (busy) return;
      if (data.status === "ready") fire();
      else {
        if (data.status === "failed") data.reload();
        setPending(true);
      }
    },
  };
}
