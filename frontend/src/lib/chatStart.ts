// A chat that starts on the student's first message ("Just ask": backend
// services/just_ask.py): one stream opens the chat and answers that message as
// its first turn — the `session` event names the chat (lib/chatStartEvents.ts),
// then the turn streams as POST /chat/stream's does (activity rows, tokens, an
// artifact), and `done` is the saved turn with the chat's `session_id`. A
// crisis-support answer instead opens no chat: one `done` carrying the card
// and `session_id: null` (docs/safety/crisis-support.md).
import { consumeChatStream, LOOP_DEEP_LINK_MODES, LOOP_STREAM, type LoopTurnResult, type StreamChatHandlers } from '@/lib/api';

export interface ChatStart {
  userId: string;
  courseId: string;
  /** The chat's name: what the student typed. */
  topic: string;
  /** The chat's first message. */
  message: string;
  mode?: string | null;
  /** Send to tutor's note, while `topic` is still its title (lib/api.ts `startLoopSession`). */
  fromNoteId?: string | null;
  /** The Library files the first message carries (the box's "+"). */
  documentIds?: readonly string[];
  /** The screenshots it carries (chat/Screenshots.tsx). */
  imageIds?: readonly string[];
}

export type ChatStartResult = LoopTurnResult & { session_id?: string | null };

export const streamChatStart = (start: ChatStart, handlers: StreamChatHandlers = {}) =>
  consumeChatStream('/api/learn/loop/start-session/stream', {
    user_id: start.userId,
    topic: start.topic,
    course_id: start.courseId,
    origin: 'just_ask',
    message: start.message,
    ...(start.mode && (LOOP_DEEP_LINK_MODES as readonly string[]).includes(start.mode) ? { mode: start.mode } : {}),
    ...(start.fromNoteId ? { from_note_id: start.fromNoteId } : {}),
    ...(start.documentIds?.length ? { document_ids: start.documentIds } : {}),
    ...(start.imageIds?.length ? { image_ids: start.imageIds } : {}),
  }, handlers, LOOP_STREAM) as Promise<ChatStartResult>;
