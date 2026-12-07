"use client";
/**
 * The session's conversation: every phase is one chat (Chat.dc.html). This owns
 * the rows, the reply being streamed, and the seed that puts text back in the
 * composer — a message a budget pause answered with no reply, or a written
 * answer that was not graded.
 *
 * State only — `useLoopTurns` owns the streams.
 */

import { useCallback, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { ChatDraft } from "./types";

export interface LoopChatState {
  messages: ChatMsg[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMsg[]>>;
  /** Append one row. Stable, so a caller's deps do not change with the log. */
  push: (row: ChatMsg) => void;
  /** null = no reply is streaming. */
  streamingText: string | null;
  setStreamingText: (text: string | null) => void;
  streaming: boolean;
  /** ChatPanel applies `text` whenever `key` changes. */
  draft: ChatDraft;
  /** Put `text` back in the composer. */
  seedDraft: (text: string) => void;
  reset: () => void;
}

export function useLoopChat(): LoopChatState {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [draft, setDraft] = useState<ChatDraft>({ text: "", key: 0 });

  const push = useCallback((row: ChatMsg) => setMessages((prev) => [...prev, row]), []);
  const seedDraft = useCallback((text: string) => setDraft((d) => ({ text, key: d.key + 1 })), []);
  const reset = useCallback(() => {
    setMessages([]);
    setStreamingText(null);
  }, []);

  return {
    messages, setMessages, push, streamingText, setStreamingText,
    streaming: streamingText !== null, draft, seedDraft, reset,
  };
}
