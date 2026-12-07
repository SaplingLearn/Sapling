"use client";

/**
 * Clov's live answers (build spec 7.5): Clov is the tutor. A typed question
 * opens a normal tutor session carrying `graph_context` (ids only: the
 * server rebuilds the facts and runs the tutor without its write tools), then
 * streams the answer into the panel through the same SSE client as /learn.
 *
 * Like the quiz's "ask" panel (`quiz/question/askTurn.ts`), the session's
 * opening greeting is not shown: the student asked something, so the first
 * thing they read is its answer.
 */
import React from "react";
import { crisisSupportIn, type CrisisSupport } from "@/lib/crisisSupport";
import { readableError } from "@/lib/errorMessage";
import { askClov, startClov, type GraphContext } from "@/lib/graphMode/api";

export type ClovAbout = { topic: string; courseId?: string; context: GraphContext };

export type LiveTurn = {
  q: string;
  text: string;
  state: "waiting" | "streaming" | "done" | "error";
  crisis?: CrisisSupport;
};

const FAILED = "Clov couldn't answer just now. Try again.";

export function useClovChat(userId: string | null | undefined) {
  const [live, setLive] = React.useState<LiveTurn | null>(null);
  const session = React.useRef<string | null>(null);
  const running = React.useRef<AbortController | null>(null);

  const stop = React.useCallback(() => {
    running.current?.abort();
    running.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);

  /** Back to Clov's fixed lines. The session stays, for the next question. */
  const clear = React.useCallback(() => {
    stop();
    setLive(null);
  }, [stop]);

  const ask = React.useCallback(async (q: string, about: ClovAbout) => {
    if (!userId) return;
    stop();
    const turn = new AbortController();
    running.current = turn;
    const { signal } = turn;
    const mine = (next: (cur: LiveTurn) => LiveTurn) => setLive((cur) => (cur && !signal.aborted ? next(cur) : cur));
    setLive({ q, text: "", state: "waiting" });
    try {
      if (!session.current) {
        const started = await startClov(userId, about.topic, about.courseId, about.context, { signal });
        const crisis = crisisSupportIn(started);
        if (crisis) return mine((cur) => ({ ...cur, state: "done", crisis }));
        session.current = started.session_id ?? null;
        if (!session.current) throw new Error(FAILED);
      }
      const res = await askClov(session.current, userId, q, about.context, crypto.randomUUID(), {
        signal,
        onToken: (delta) => mine((cur) => ({ ...cur, text: cur.text + delta, state: "streaming" })),
      });
      const crisis = crisisSupportIn(res);
      mine((cur) => ({ ...cur, text: res.reply || cur.text, state: "done", crisis: crisis ?? undefined }));
    } catch (err) {
      if (signal.aborted) return;
      // A partial answer stays on screen (ADR 0020); the error follows it.
      const why = err instanceof Error ? readableError(err, FAILED) : FAILED;
      mine((cur) => ({ ...cur, text: cur.text ? `${cur.text}\n\n${why}` : why, state: "error" }));
    }
  }, [userId, stop]);

  return { live, ask, clear, busy: live?.state === "waiting" || live?.state === "streaming" };
}

export type ClovChat = ReturnType<typeof useClovChat>;
