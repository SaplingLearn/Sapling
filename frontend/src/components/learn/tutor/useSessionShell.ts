"use client";
// Which shell the session on screen gets (docs/design/tutor-plans-hierarchy.md
// "Session kinds"): a plan session (boards 3, 4, 5, 13), a chat (board 11) or
// an older plan-less loop session. The kind is the listed row's, then what
// GET /status said, then what the start that made the session asked for; the
// start's is known before /status returns, so a chat never flashes the plan
// shell. A session a plan lists (`useSessionPlan`) is a plan session even
// before any list says so. It also keeps what /status says a chat's "Check me
// on <concept>" may offer (`checkable_node_ids`).
import { useCallback, useState } from "react";
import { kindOf, type KindFields, type SessionKind, type TutorSessionRow } from "./sessions";

/** What GET /status says the session is: its kind (or plan), and the older
 *  `ungraded` flag a "Just ask" chat carried before kinds. */
export function statusKind(st: Pick<ShellStatus, "kind" | "plan_id" | "ungraded">): SessionKind | null {
  return kindOf(st) ?? (st.ungraded ? "chat" : null);
}

type Known = { status: Record<string, SessionKind>; start: Record<string, SessionKind>; next: SessionKind | null };

/** What GET /status carries for the shell: the kind fields, the older flag,
 *  the concept a chat is on (`focus_node_id`) and the concepts it can check. */
export type ShellStatus = KindFields & { ungraded?: boolean; focus_node_id?: string | null; checkable_node_ids?: string[] };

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
  const [checkable, setCheckable] = useState<{ sid: string; ids: ReadonlySet<string> } | null>(null);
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
    if (st.checkable_node_ids) setCheckable({ sid, ids: new Set(st.checkable_node_ids) });
  }, []);
  /** A chat's check on `nodeId` was its last (or there was none left): stop offering it. */
  const spent = useCallback((sid: string, nodeId: string) => setCheckable((c) => {
    if (!c || c.sid !== sid || !c.ids.has(nodeId)) return c;
    const ids = new Set(c.ids);
    ids.delete(nodeId);
    return { sid, ids };
  }), []);
  return {
    kind: shellKind(sessionId, row, known, opts), begin, adopt, mark, noteStatus, spent,
    /** The concept GET /status says the session on screen is on (a chat's quick checks); null when it named none. */
    statusFocus: focus && focus.sid === sessionId ? focus.nodeId : null,
    /** The concepts the chat on screen can be checked on; null until /status says. */
    checkable: checkable && checkable.sid === sessionId ? checkable.ids : null,
  };
}
