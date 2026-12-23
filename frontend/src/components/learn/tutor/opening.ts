"use client";
// Starting a chat from a page (New chat, a course's page; owner, 2026-12-03).
// The page gives way to the chat at once, and the chat is a conversation from
// its first frame: what the student typed is its first message, and the turn
// that answers it streams below it from the start (lib/chatStart.ts: the
// thinking row, then its activity and text, as any turn's). The message fades
// in with its page and does not also rise (`still`): the notices open above
// the conversation a moment later and ease it down, and a rise first read as a
// hop up and back (owner, 2026-12-03).
import { useCallback, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { TutorSessionRow } from "./sessions";

type Opening = {
  /** One per start: its own messages. */
  key: number;
  /** What the student typed, the chat's first message. */
  said: ChatMsg;
  /** Names the session in the header until its own row is listed. */
  row: TutorSessionRow;
  /** The session on screen when the start began: it is wrapped up first. */
  from: string | null;
  /** The session the start opened. */
  sid: string | null;
  /** The start has not opened its session yet (nor failed). */
  pending: boolean;
};

let starts = 0;

/** The conversation a start shows: `pending`, only the typed line (the
 *  session it leaves is not shown under it); once its chat is on screen, the
 *  typed line stays above that chat's log. */
export function openingLog(log: ChatMsg[], o: { said: ChatMsg } | null, pending: boolean): ChatMsg[] {
  if (!o) return log;
  return pending ? [o.said] : [o.said, ...log];
}

export function useOpening(sessionId: string | null) {
  const [o, setO] = useState<Opening | null>(null);
  // The session on screen is the one being left, or none yet: anything else
  // (the student opened another session meanwhile) is not this start's.
  const pending = !!o && o.pending && (sessionId === null || sessionId === o.from);
  const mine = !!o && (pending || (o.sid !== null && o.sid === sessionId));
  const shown = mine ? o : null;

  /** Run a chat's start on `said`, what the student typed: its first message
   *  and its name (`files`: the Library files that message carries;
   *  `imageIds`: the screenshots it carries). */
  const start = <T,>(
    said: string, run: () => Promise<T>, files?: ChatMsg["attachments"], imageIds: readonly string[] = [],
  ): Promise<T> => {
    if (pending) return run(); // a start is under way: `run` starts nothing
    const key = ++starts;
    setO({
      key, from: sessionId, sid: null, pending: true,
      said: {
        id: `opening-${key}-said`, role: "user", content: said, still: true,
        ...(files?.length ? { attachments: files } : {}),
        ...(imageIds.length ? { screenshots: imageIds.map((id) => ({ id })) } : {}),
      },
      row: { id: "", topic: said, courseId: null, startedAt: "", open: true },
    });
    // opened, refused, failed or overtaken: the start is over either way
    return run().finally(() => setO((cur) => (cur?.key === key && cur.pending ? { ...cur, pending: false } : cur)));
  };

  /** The start opened `id`: the typed line belongs to that session. */
  const adopt = useCallback((id: string) => setO((cur) => (cur?.pending ? { ...cur, sid: id, pending: false } : cur)), []);

  const log = useCallback((messages: ChatMsg[]) => openingLog(messages, shown, pending), [shown, pending]);

  return {
    /** The conversation a start shows, from its typed line on — the same before and after its session opens, so
     *  adopting the session is not a new conversation (ChatPanel's `sessionKey`); null when no start's is shown. */
    key: shown ? `opening-${shown.key}` : null,
    /** A start is under way and its session is not here yet. */
    pending,
    start,
    adopt,
    /** The session's log with the start's rows. Stable while nothing changes. */
    log,
    /** What the session being left had on screen: not shown over a start. */
    over: <T,>(value: T): T | null => (pending ? null : value),
    /** The session's row, or the start's stand-in until it is listed. */
    row: (listed: TutorSessionRow | null): TutorSessionRow | null => (pending ? shown?.row ?? null : listed ?? shown?.row ?? null),
  };
}
