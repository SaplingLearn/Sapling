"use client";
// Starting a session from a page (New session, a course's page; owner,
// 2026-12-03). The page gives way to the session at once, and the session is a
// conversation from its first frame: what the student typed is its first
// message, and the tutor's typing row stands where its opener lands. The
// message fades in with its page and does not also rise (`still`): the plan's
// pills and the notices open above the conversation a moment later and ease it
// down, and a rise first read as a hop up and back (owner, 2026-12-03). A
// start with nothing typed (a suggestion, a concept, Just ask) shows the
// typing row alone. Until now the screen cut to a line of text, then swapped
// to the conversation when the session arrived.
import { useCallback, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { TutorSessionRow } from "./sessions";

export const OPENING_COPY = { starting: "Starting your session…", ask: "Just ask" };

type Opening = {
  /** One per start: its own messages. */
  key: number;
  /** What the student typed, as their first message; null when nothing was. */
  said: ChatMsg | null;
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

/** The typing row's message: the tutor is opening the session. */
const typing = (key: number): ChatMsg => ({ id: `opening-${key}-tutor`, role: "assistant", content: "", loading: true, loadingLabel: OPENING_COPY.starting });

/** The conversation a start shows: `pending`, only the start's own rows (the
 *  session it leaves is not shown under them); once its session is on screen,
 *  the typed line stays above that session's log. */
export function openingLog(log: ChatMsg[], o: { key: number; said: ChatMsg | null } | null, pending: boolean): ChatMsg[] {
  if (!o) return log;
  if (pending) return o.said ? [o.said, typing(o.key)] : [typing(o.key)];
  return o.said ? [o.said, ...log] : log;
}

export function useOpening(sessionId: string | null) {
  const [o, setO] = useState<Opening | null>(null);
  // The session on screen is the one being left, or none yet: anything else
  // (the student opened another session meanwhile) is not this start's.
  const pending = !!o && o.pending && (sessionId === null || sessionId === o.from);
  const mine = !!o && (pending || (o.sid !== null && o.sid === sessionId));
  const shown = mine ? o : null;

  /** Run a start named `topic` (`typed`: the student wrote it; `ask`: Just ask). */
  const start = <T,>(opts: { topic?: string; typed?: boolean; ask?: boolean }, run: () => Promise<T>): Promise<T> => {
    if (pending) return run(); // a start is under way: `run` starts nothing
    const key = ++starts;
    const said = opts.typed ? opts.topic?.trim() : "";
    setO({
      key, from: sessionId, sid: null, pending: true,
      said: said ? { id: `opening-${key}-said`, role: "user", content: said, still: true } : null,
      row: { id: "", topic: opts.ask ? OPENING_COPY.ask : opts.topic ?? "", courseId: null, startedAt: "", open: true },
    });
    // opened, refused, failed or overtaken: the start is over either way
    return run().finally(() => setO((cur) => (cur?.key === key && cur.pending ? { ...cur, pending: false } : cur)));
  };

  /** The start opened `id`: the typed line belongs to that session. */
  const adopt = useCallback((id: string) => setO((cur) => (cur?.pending ? { ...cur, sid: id, pending: false } : cur)), []);

  const log = useCallback((messages: ChatMsg[]) => openingLog(messages, shown, pending), [shown, pending]);

  return {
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
