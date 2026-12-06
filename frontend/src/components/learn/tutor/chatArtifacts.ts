// Where a chat's artifacts go in its conversation (docs/design/tutor-artifacts-in-chat.md):
// the student asks in plain words ("make me a cheat sheet on recursion"), the
// Tutor makes it before its reply, and the card that opens it sits under that
// reply. Pure: useChatArtifacts holds the state, TurnArtifacts draws it.
//
// - Made on this screen: the card goes under the reply the turn's `done` (or
//   the JSON turn) added (`live`: row id → that message's id).
// - After a reload the transcript does not store the card. A row of the open
//   session goes under the first tutor message written at or after it (the
//   row is stored before the reply runs), read off the messages' `created_at`.
// - Neither (the reply failed, or nothing came after): it is loose, and a
//   chat's log ends with it (ChatTail), as before.
import type { ChatArtifactRow } from "@/lib/api";
import { artifactIdOf } from "../chat/artifacts/useCourseArtifacts";

type Msg = { id: string; role: string };

export type Placed = {
  /** Message id → the artifact ids (the pane's) under it, in the order they were made. */
  under: Map<string, string[]>;
  /** Every artifact id placed under a message. */
  ids: Set<string>;
};

const time = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? NaN : t;
};

/** Each of the session's rows under the reply it belongs to (see the header). */
export function placeRows({ rows, sessionId, live, times, messages }: {
  rows: readonly ChatArtifactRow[];
  sessionId: string | null;
  live: Readonly<Record<string, string>>;
  times: Readonly<Record<string, string>>;
  messages: readonly Msg[];
}): Placed {
  const under = new Map<string, string[]>();
  const ids = new Set<string>();
  if (!sessionId) return { under, ids };
  const shown = new Set(messages.map((m) => m.id));
  const replies = messages.filter((m) => m.role === "assistant" && !Number.isNaN(time(times[m.id])));
  const mine = rows.filter((r) => r.session_id === sessionId)
    .sort((a, b) => (time(a.created_at) || 0) - (time(b.created_at) || 0));
  for (const row of mine) {
    const at = live[row.id] && shown.has(live[row.id]) ? live[row.id]
      : replies.find((m) => time(times[m.id]) >= time(row.created_at))?.id;
    if (!at) continue;
    const id = artifactIdOf(row);
    const list = under.get(at) ?? [];
    if (!list.includes(id)) list.push(id);
    under.set(at, list);
    ids.add(id);
  }
  return { under, ids };
}

/** "a " / "an " / "" before a label in a sentence ("flashcards" takes none). */
export function article(label: string): string {
  const word = label.trim().toLowerCase();
  if (word.endsWith("s")) return "";
  return /^[aeiou]/.test(word) ? "an " : "a ";
}

/** The placeholder while it is made: "Making a cheat sheet…". */
export const makingCopy = (label: string): string => `Making ${article(label)}${label.trim().toLowerCase()}…`;

/** A "which one?" chip's message: "Make me a cheat sheet on recursion". */
export function pickText(label: string, topic: string): string {
  const what = `Make me ${article(label)}${label.trim().toLowerCase()}`;
  return topic ? `${what} on ${topic}` : what;
}
