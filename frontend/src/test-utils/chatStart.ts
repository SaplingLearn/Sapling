// A fake of lib/chatStart.ts's `streamChatStart` for the Tutor's tests: the
// stream opens chat `sid` (its `session` event), then answers the first
// message with `turn` (its `done`, which carries the chat's id).
import type { StreamChatHandlers } from "@/lib/api";
import type { ChatStart, ChatStartResult } from "@/lib/chatStart";

export const chatOpens = (sid: string, turn: object = {}) =>
  async (_start: ChatStart, h: StreamChatHandlers = {}): Promise<ChatStartResult> => {
    h.onSession?.(sid);
    return { reply: "", graph_update: { new_nodes: [], new_edges: [] }, mastery_changes: [], ...turn, session_id: sid } as ChatStartResult;
  };

/** What a chat start asked for: the client's first argument. */
export const chatStartOf = (fn: { mock: { calls: unknown[][] } }, call = 0) => fn.mock.calls[call]?.[0] as ChatStart | undefined;
