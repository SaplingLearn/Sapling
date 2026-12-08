"use client";
// The tutor's activity trail in a conversation (docs/design/tutor-activity-trail.md):
// the rows of the turn under way, as its `tool` events arrive, and the
// finished trail a reply keeps (its `done.activity`, or a JSON turn's
// `activity`, which is also what the session's messages read gives back after
// a reload). LoopLearn wires three seams: `turn.handlers` into a streamed
// turn's handlers, `turn.served` into the reply's message, and `live` into
// ChatPanel's `streamingActivity`. `paneIdOf` says what a row's item opens
// beside the chat.
import { useMemo, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { OpenableActivityItem } from "@/components/chat/ActivityTrail";
import type { ChatArtifactRow, StreamChatHandlers } from "@/lib/api";
import { withActivityRow, type TutorActivityRow, type WithTutorActivity } from "@/lib/tutorActivity";
import { artifactIdOf } from "../chat/artifacts/useCourseArtifacts";

export type TurnActivity = {
  /** A streamed turn's `tool` handler (only while `accepts()` the turn's events);
   *  starts the turn's trail empty. */
  handlers: (accepts: () => boolean) => Pick<StreamChatHandlers, "onTool">;
  /** What the reply's message carries: the trail the server saved with it. */
  served: (res: WithTutorActivity) => Partial<ChatMsg>;
};

export function useTurnActivity() {
  const [live, setLive] = useState<TutorActivityRow[]>([]);
  const turn = useMemo<TurnActivity>(() => ({
    handlers: (accepts) => {
      setLive([]);
      return { onTool: (row) => { if (accepts()) setLive((rows) => withActivityRow(rows, row)); } };
    },
    served: (res) => (res.activity && res.activity.length > 0 ? { activity: res.activity } : {}),
  }), []);
  return { live, turn };
}

/** The pane id a trail item opens: a course file is `material:<id>` (as the
 *  session's materials are listed), an artifact its own card's id (a deck by
 *  its topic, when its row is known). */
export function paneIdOf(item: OpenableActivityItem, rows: readonly ChatArtifactRow[]): string {
  if (item.kind === "material") return `material:${item.id}`;
  const row = rows.find((r) => r.id === item.id);
  return row ? artifactIdOf(row) : `made:${item.id}`;
}
