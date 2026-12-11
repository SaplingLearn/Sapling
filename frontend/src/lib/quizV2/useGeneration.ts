/**
 * Following a session's generation (handoff §10.3; spec §6.1).
 *
 * A session exists before its questions do, so the screen that shows one
 * has to keep listening while it is being written: each step of the four,
 * each question as it is verified, and how it ended. This is that listener.
 *
 * It is a hook rather than part of the screen for one reason: it has a
 * lifetime of its own. It starts when a session whose generation is still
 * running is on screen and stops when the generation does, when the session
 * changes, or when the screen goes away — and closing the stream on each of
 * those is the part that is easy to get wrong inline.
 *
 * The stream says a question EXISTS; it does not carry it. Each time it
 * says so the list of questions is read again, so what the machine holds is
 * always what the server would serve, never a client's reconstruction.
 */

import React from "react";

import { fetchQuizV2ReadyItems, followQuizV2Generation } from "./api";
import { frameEvent } from "./machine";
import type { QuizV2Event, QuizV2State } from "./machine";

export function useQuizV2Generation(
  userId: string | null,
  state: Pick<QuizV2State, "sessionId" | "generation" | "items">,
  dispatch: React.Dispatch<QuizV2Event>,
): void {
  const { sessionId, generation } = state;
  // The questions already on screen, so a replayed `question_ready` for one
  // of them (the stream always starts from the beginning) costs no request.
  const known = React.useRef<Set<string>>(new Set());
  known.current = new Set(state.items.map((item) => item.id));

  React.useEffect(() => {
    if (!userId || !sessionId || generation !== "running") return undefined;
    const abort = new AbortController();
    let live = true;

    const refresh = async () => {
      try {
        const { items } = await fetchQuizV2ReadyItems(userId, sessionId);
        if (!live) return;
        for (const item of items) known.current.add(item.id);
        dispatch({ type: "generation/items", items });
      } catch {
        // One missed read is not a failed quiz: the next `question_ready`,
        // or the `ready` that ends the stream, reads the list again.
      }
    };

    void (async () => {
      try {
        for await (const frame of followQuizV2Generation(userId, sessionId, abort.signal)) {
          if (!live) return;
          if (frame.event === "question_ready") {
            if (!known.current.has(frame.item_id)) await refresh();
          } else if (frame.event === "ready") {
            // Read once more before saying it is over, so "done" is never
            // announced with a question still missing from the list.
            await refresh();
            if (live) dispatch({ type: "generation/done", short: Boolean(frame.short) });
          } else {
            const event = frameEvent(frame);
            if (event) dispatch(event);
          }
        }
      } catch {
        // A thrown fetch is the network, not the pipeline. The generation
        // may well still be running; the student can try again and will be
        // told the same story from the start.
        if (live) {
          dispatch({
            type: "generation/error",
            code: "QUIZ_V2_GENERATION_FAILED",
            retryable: true,
          });
        }
      }
    })();

    return () => {
      live = false;
      abort.abort();
    };
  }, [userId, sessionId, generation, dispatch]);
}
