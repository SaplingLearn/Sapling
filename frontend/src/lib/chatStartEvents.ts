// A chat's first message is answered on the stream that starts the chat (POST
// /api/learn/loop/start-session/stream, lib/chatStart.ts): its first event,
// `session`, names the chat the server just opened, before anything the turn
// does. This is that event's handler (lib/api.ts spreads it in, so api.ts
// stays under its size ceiling).
import type { StreamEventHandler } from '@/lib/api';

/** The handler a chat start's `session` event reaches. */
export interface ChatStartHandlers {
  onSession?: (sessionId: string) => void;
}

export const CHAT_START_EVENT_HANDLERS: [string, StreamEventHandler][] = [
  ['session', (ev, _p, h) => h.onSession?.(String(ev.data?.session_id ?? ''))],
];
