"use client";

/**
 * Clov's live answers (build spec 7.5): Clov is the tutor. The first typed
 * question opens a "just ask" chat on it, carrying `graph_context` (ids only:
 * the server rebuilds the facts; the chat grades nothing and the tutor has
 * read tools only), and its answer streams into the panel through the same
 * SSE client as the Tutor page. Later questions are turns of that chat.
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
    const handlers = {
      signal,
      onToken: (delta: string) => mine((cur) => ({ ...cur, text: cur.text + delta, state: "streaming" })),
      // The server withdrew what it streamed: the full text follows as tokens.
      onRetract: () => mine((cur) => ({ ...cur, text: "" })),
      // The chat exists from its first event, so a stopped first answer still has one.
      onSession: (id: string) => {
        if (id) session.current = id;
      },
    };
    try {
      const res = session.current
        ? await askClov(session.current, userId, q, about.context, crypto.randomUUID(), handlers)
        : await startClov(userId, about.topic, about.courseId, q, about.context, handlers);
      // A crisis-support answer to a first question opens no chat (`session_id: null`).
      if (!session.current) session.current = res.session_id ?? null;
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
