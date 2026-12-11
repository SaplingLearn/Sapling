"use client";
// Which shell the session on screen gets (docs/design/tutor-plans-hierarchy.md
// "Session kinds"): a plan session (boards 3, 4, 5, 13), a chat (board 11) or
// an older plan-less loop session. The kind is the listed row's, then what
// GET /status said, then what the start that made the session asked for; the
// start's is known before /status returns, so a chat never flashes the plan
// shell. A session a plan lists (`useSessionPlan`) is a plan session even
// before any list says so. It also keeps the concepts a chat's "Check me on
// <concept>" may offer: GET /checkable, read once the chat's status lands
// (its own request, so the chat never waits on it; owner decision 2026-12-07).
import { useCallback, useState } from "react";
import { getLoopCheckable } from "@/lib/api";
import { kindOf, type KindFields, type SessionKind, type TutorSessionRow } from "./sessions";

/** What GET /status says the session is: its kind (or plan), and the older
 *  `ungraded` flag a "Just ask" chat carried before kinds. */
export function statusKind(st: Pick<ShellStatus, "kind" | "plan_id" | "ungraded">): SessionKind | null {
  return kindOf(st) ?? (st.ungraded ? "chat" : null);
}

type Known = { status: Record<string, SessionKind>; start: Record<string, SessionKind>; next: SessionKind | null };

/** What GET /status carries for the shell: the kind fields, the older flag
 *  and the concept a chat is on (`focus_node_id`). */
export type ShellStatus = KindFields & { ungraded?: boolean; focus_node_id?: string | null };

/** The kind of `sessionId` from what is known (pure; the hook's rule). */
export function shellKind(
  sessionId: string | null,
  row: Pick<TutorSessionRow, "kind"> | null,
  known: Known,
  { pending = false, planned = false }: { pending?: boolean; planned?: boolean } = {},
): SessionKind {
  if (pending && known.next) return known.next; // a start is under way: its own kind, not the session it leaves
  if (!sessionId) return known.next ?? "session";
  return row?.kind ?? known.status[sessionId] ?? known.start[sessionId] ?? (planned ? "plan" : "session");
}

export function useSessionShell(
  sessionId: string | null, row: Pick<TutorSessionRow, "kind"> | null, opts: { pending: boolean; planned: boolean; userId: string },
) {
  const { userId } = opts;
  const [known, setKnown] = useState<Known>({ status: {}, start: {}, next: null });
  const [focus, setFocus] = useState<{ sid: string; nodeId: string | null } | null>(null);
  const [checkable, setCheckable] = useState<{ sid: string; ids: ReadonlySet<string> } | null>(null);
  /** A start of `kind` begins (its session is not here yet). */
  const begin = useCallback((kind: SessionKind) => setKnown((k) => ({ ...k, next: kind })), []);
  /** The start opened `sid`: it is of the kind the start asked for. */
  const adopt = useCallback((sid: string) => setKnown((k) => (k.next ? { ...k, start: { ...k.start, [sid]: k.next }, next: null } : k)), []);
  /** A start elsewhere (a plan's Start) opened `sid` as `kind`. */
  const mark = useCallback((sid: string, kind: SessionKind) => setKnown((k) => ({ ...k, start: { ...k.start, [sid]: kind } })), []);
  /** GET /checkable: the concepts the chat `sid` can be checked on. Never
   *  awaited; a failed read keeps what is known (none at first: Check me stays
   *  hidden), with no error and no retry. */
  const loadCheckable = useCallback((sid: string) => {
    getLoopCheckable(sid, userId).then((ids) => setCheckable({ sid, ids: new Set(ids) }), () => {});
  }, [userId]);
  /** GET /status (a resume, a reconcile) said what `sid` is; a chat's status
   *  is followed by its /checkable read, as every status re-read was before. */
  const noteStatus = useCallback((sid: string, st: ShellStatus) => {
    const kind = statusKind(st);
    if (kind) setKnown((k) => (k.status[sid] === kind ? k : { ...k, status: { ...k.status, [sid]: kind } }));
    if (st.focus_node_id !== undefined) setFocus({ sid, nodeId: st.focus_node_id ?? null });
    if (kind === "chat") loadCheckable(sid);
  }, [loadCheckable]);
  /** A chat's check on `nodeId` was its last (or there was none left): stop offering it. */
  const spent = useCallback((sid: string, nodeId: string) => setCheckable((c) => {
    if (!c || c.sid !== sid || !c.ids.has(nodeId)) return c;
    const ids = new Set(c.ids);
    ids.delete(nodeId);
    return { sid, ids };
  }), []);
  return {
    kind: shellKind(sessionId, row, known, opts), begin, adopt, mark, noteStatus, loadCheckable, spent,
    /** The concept GET /status says the session on screen is on (a chat's quick checks); null when it named none. */
    statusFocus: focus && focus.sid === sessionId ? focus.nodeId : null,
    /** The concepts the chat on screen can be checked on; null until GET /checkable answers. */
    checkable: checkable && checkable.sid === sessionId ? checkable.ids : null,
  };
}
