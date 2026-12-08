// A chat's quick check (docs/design/tutor-plans-hierarchy.md "Chat quick
// checks"; board 11): "Check me on <concept>" poses one check on the concept
// the chat is about, graded like any other (it counts toward that concept),
// with a Hint and a Skip. The concept is the one the chat's status names
// (`focus_node_id`, else the concept tagged on the latest tutor turn), else
// the course concept whose name the latest turns mention. "Check me" shows
// only while that concept has a check to pose (GET /checkable, read after the
// chat's status, minus those whose last check was posed since): no dead button.
//
// The requests are lib/api.ts's `checkLoopChatConcept` and
// `skipLoopChatCheck`; the answer goes through the loop's
// /check/answer/stream, as every check's does.
import { checkLoopChatConcept, type LoopCheckNext } from "@/lib/api";

/** Pose one check on `nodeId` in the chat, as "Check me"'s answer: a posed (or
 *  already open) check, a saved grade still being checked, or none for that
 *  concept (named, so "Check me" says which — its last check went after
 *  /checkable offered it). `spent(nodeId)` when the concept has no check left:
 *  this was its last, or there was none. */
export async function chatCheck(
  sessionId: string, userId: string, nodeId: string, spent?: (nodeId: string) => void,
): Promise<LoopCheckNext> {
  const r = await checkLoopChatConcept(sessionId, userId, nodeId);
  if (r.outcome === "pending_grade") return { phase: "check", pending_grade: r.pending_grade ?? null };
  if (r.check) {
    if (r.outcome === "posed" && r.checks_left === false) spent?.(nodeId);
    return { phase: "check", check: r.check };
  }
  spent?.(nodeId);
  return { phase: "teach", check: null, checks_unavailable_node_ids: [r.node_id ?? nodeId] };
}

/** The concept "Check me on <concept>" names in a chat: the chat's own, while
 *  it has a check to pose; else null (no Check me). */
export function checkMeConcept(
  target: { id: string; name: string } | null, checkable: ReadonlySet<string> | null,
): string | null {
  return target && checkable?.has(target.id) ? target.name : null;
}

/** How far back the chat's own words are read for a concept's name. */
const RECENT_TURNS = 4;

/** `text` names `name` as words (any case), not inside another word. */
function mentions(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(text);
}

/** The concept a chat is about: `focus` (the status's, or a turn's tag) when
 *  it is one of the course's, else the course concept whose name the latest
 *  turns mention (the longest name wins: "linked lists" over "lists"). */
export function chatConcept(
  focus: string | null,
  messages: readonly { role: string; content: string }[],
  concepts: readonly { id: string; name: string }[],
): { id: string; name: string } | null {
  const own = focus ? concepts.find((c) => c.id === focus) : undefined;
  if (own) return own;
  const said = messages.slice(-RECENT_TURNS).map((m) => m.content).join("\n");
  if (!said) return null;
  const named = concepts.filter((c) => c.name.trim().length > 2 && mentions(said, c.name.trim()));
  return named.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

/** The concept a chat on screen is about (null for any other kind). */
export function chatTargetOf(
  kind: string,
  focus: string | null,
  messages: readonly { role: string; content: string }[],
  nodes: readonly { id: string; name: string; is_subject_root?: boolean }[],
): { id: string; name: string } | null {
  return kind === "chat" ? chatConcept(focus, messages, nodes.filter((n) => !n.is_subject_root)) : null;
}
