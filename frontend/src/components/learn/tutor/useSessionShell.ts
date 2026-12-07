"use client";
// Which shell the session on screen gets (docs/design/tutor-plans-hierarchy.md
// "Session kinds"): a plan session (boards 3, 4, 5, 13), a chat (board 11) or
// an older plan-less loop session. The kind is the listed row's, then what
// GET /status said, then what the start that made the session asked for; the
// start's is known before /status returns, so a chat never flashes the plan
// shell. A session a plan lists (`useSessionPlan`) is a plan session even
// before any list says so.
import { useCallback, useState } from "react";
import { kindOf, type KindFields, type SessionKind, type TutorSessionRow } from "./sessions";

/** What GET /status says the session is: its kind (or plan), and the older
 *  `ungraded` flag a "Just ask" chat carried before kinds. */
export function statusKind(st: Pick<ShellStatus, "kind" | "plan_id" | "ungraded">): SessionKind | null {
  return kindOf(st) ?? (st.ungraded ? "chat" : null);
}

type Known = { status: Record<string, SessionKind>; start: Record<string, SessionKind>; next: SessionKind | null };

/** What GET /status carries for the shell: the kind fields, the older flag,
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

export function useSessionShell(sessionId: string | null, row: Pick<TutorSessionRow, "kind"> | null, opts: { pending: boolean; planned: boolean }) {
  const [known, setKnown] = useState<Known>({ status: {}, start: {}, next: null });
  const [focus, setFocus] = useState<{ sid: string; nodeId: string | null } | null>(null);
  /** A start of `kind` begins (its session is not here yet). */
  const begin = useCallback((kind: SessionKind) => setKnown((k) => ({ ...k, next: kind })), []);
  /** The start opened `sid`: it is of the kind the start asked for. */
  const adopt = useCallback((sid: string) => setKnown((k) => (k.next ? { ...k, start: { ...k.start, [sid]: k.next }, next: null } : k)), []);
  /** A start elsewhere (a plan's Start) opened `sid` as `kind`. */
  const mark = useCallback((sid: string, kind: SessionKind) => setKnown((k) => ({ ...k, start: { ...k.start, [sid]: kind } })), []);
  /** GET /status (a resume, a reconcile) said what `sid` is. */
  const noteStatus = useCallback((sid: string, st: ShellStatus) => {
    const kind = statusKind(st);
    if (kind) setKnown((k) => (k.status[sid] === kind ? k : { ...k, status: { ...k.status, [sid]: kind } }));
    if (st.focus_node_id !== undefined) setFocus({ sid, nodeId: st.focus_node_id ?? null });
  }, []);
  return {
    kind: shellKind(sessionId, row, known, opts), begin, adopt, mark, noteStatus,
    /** The concept GET /status says the session on screen is on (a chat's quick checks); null when it named none. */
    statusFocus: focus && focus.sid === sessionId ? focus.nodeId : null,
  };
}
