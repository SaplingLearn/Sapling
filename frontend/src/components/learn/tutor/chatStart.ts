// A chat's start in the Tutor (docs/design/tutor-activity-trail.md): what the
// student typed is the chat's first message, answered on the stream that opens
// the chat (lib/chatStart.ts). It runs as a turn (LoopLearn's `runTurn`), so
// the thinking row, the turn's activity, an artifact and the text stream in
// from the first message as any turn's do; the chat is on screen from the
// stream's `session` event (`onSession`), before any of them. A crisis-support
// card answers instead of a chat (no `session` event; the turn's crisis branch
// shows it); one beside Send to tutor's note sits beside the chat
// (`crisis_support_alongside`), unless the notetaker just showed it. An error
// before the chat opened is the start's (the start card's retry); after, the
// turn's (its text stays, Retry sends the message again).
import { streamChatStart, type ChatStart, type ChatStartResult } from "@/lib/chatStart";
import type { LoopTurnResult, StreamChatHandlers } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";

/** What a start asks for (LoopLearn's starts): `first` makes it a chat on that
 *  message; `closeCurrent` wraps up the open session on screen first. */
export type StartAsk = { closeCurrent?: boolean; topic?: string; mode?: string; first?: string };

type RunTurn = (
  run: (h: StreamChatHandlers) => Promise<LoopTurnResult>,
  opts: { retryText?: string; onError?: (err: unknown) => boolean },
) => Promise<unknown>;

export type ChatStartSeams = {
  runTurn: RunTurn;
  /** The chat the stream opened: put it on screen. False when this screen no longer owns the start. */
  onSession: (sessionId: string) => boolean;
  /** The crisis-support card, beside the chat. */
  interceptCrisis: (r: WithCrisisSupport) => void;
  /** The start failed before its chat opened. */
  startFailed: (err: unknown) => void;
};

export async function runChatStart(start: ChatStart, cardShown: boolean, seams: ChatStartSeams): Promise<void> {
  let opened = false;
  const beside = (r: ChatStartResult): ChatStartResult => {
    if (!r.crisis_support_alongside) return r;
    if (!cardShown) seams.interceptCrisis(r);
    return { ...r, crisis_support: null };
  };
  await seams.runTurn(async (h) => beside(await streamChatStart(start, {
    ...h, onSession: (sid) => { opened = seams.onSession(sid) || opened; },
  })), {
    retryText: start.message,
    onError: (err) => {
      if (opened) return false;
      seams.startFailed(err);
      return true;
    },
  });
}
