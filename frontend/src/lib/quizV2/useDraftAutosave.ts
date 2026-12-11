"use client";

/**
 * Keeps the answer being written, so a refresh or a Leave restores it
 * (handoff §6.9, §9.2): "saved every few seconds and on blur".
 *
 * The draft lives in the machine; this only sends it. It is sent a few
 * seconds after the last change, and at once when the tab is hidden or
 * loses focus, because that is the last moment a closing tab reliably
 * gets. A failed save is silent: the answer is still on the screen, and a
 * message about a background save would interrupt the question it is
 * trying to protect.
 *
 * One refusal is not silent. A tab the session has left behind is told so
 * here (409, `QUIZ_V2_STALE`), which is how the second of two tabs learns
 * it is the second before the student has typed a whole answer into it.
 */

import React from "react";

import { saveQuizV2Progress } from "./api";
import type { QuizV2Event, QuizV2State } from "./machine";
import { codeOf } from "./refusals";

/** How long after the last change a draft is sent. */
export const DRAFT_SAVE_MS = 3000;

type Watched = Pick<
  QuizV2State,
  "sessionId" | "phase" | "draft" | "wager" | "version" | "stale" | "items" | "index"
>;

export function useQuizV2DraftAutosave(
  userId: string | null | undefined,
  state: Watched,
  dispatch: React.Dispatch<QuizV2Event>,
): void {
  const itemId = state.items[state.index]?.id;
  const { sessionId, phase, draft, wager, version, stale } = state;
  const pending = React.useRef<Parameters<typeof saveQuizV2Progress>[2] | null>(null);

  const flush = React.useCallback(() => {
    const body = pending.current;
    if (!body || !userId || !sessionId) return;
    pending.current = null;
    void saveQuizV2Progress(userId, sessionId, body).catch((err: unknown) => {
      if (codeOf(err) === "QUIZ_V2_STALE") dispatch({ type: "session/stale" });
    });
  }, [userId, sessionId, dispatch]);

  React.useEffect(() => {
    if (phase !== "answering" || stale || !itemId || !draft) {
      // Checked, skipped or refused: what was waiting to be sent is the
      // draft of a question that is no longer being answered.
      pending.current = null;
      return undefined;
    }
    pending.current = { item_id: itemId, draft, wager, version: version ?? undefined };
    const timer = window.setTimeout(flush, DRAFT_SAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, stale, itemId, draft, wager, version, flush]);

  React.useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [flush]);
}
