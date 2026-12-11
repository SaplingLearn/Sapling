/**
 * The streamed reply and the saved turn that replaces it are ONE row of the log
 * (owner, 2026-12-06): the saved turn takes over the streaming row's key, so
 * React keeps its node — no second fade-in, no height jump as it settles.
 *
 * Each stream gets its own number when it starts (never an index: a retry drops
 * a turn from the middle of the log), namespaced by the conversation it runs in.
 * When the stream ends, the first assistant turn the log did not have while it
 * streamed is its saved reply (or its interrupted partial) and inherits the key.
 * Keys of turns that left the log are dropped then.
 */
import { useState } from "react";

type Turn = { id: string; role: string };

export interface StreamKeys {
  /** How many streams this log has started. */
  n: number;
  /** The stream running: its number and the log as it last saw it. */
  live: { n: number; seen: readonly Turn[] } | null;
  /** Saved turns keyed as the stream they replaced: turn id → key. */
  keys: ReadonlyMap<string, string>;
}

export const NO_STREAMS: StreamKeys = { n: 0, live: null, keys: new Map() };

export const streamKeyOf = (conversation: string, n: number) => `stream-${conversation}-${n}`;

/** The state after a render with this log: the same object when nothing changed. */
export function advanceStreamKeys(s: StreamKeys, messages: readonly Turn[], streaming: boolean, conversation: string): StreamKeys {
  if (streaming) {
    if (!s.live) return { ...s, n: s.n + 1, live: { n: s.n + 1, seen: messages } };
    return s.live.seen === messages ? s : { ...s, live: { ...s.live, seen: messages } };
  }
  if (!s.live) return s;
  const had = new Set(s.live.seen.map((m) => m.id));
  const saved = messages.find((m) => m.role === "assistant" && !had.has(m.id));
  const present = new Set(messages.map((m) => m.id));
  const keys = new Map([...s.keys].filter(([id]) => present.has(id)));
  if (saved) keys.set(saved.id, streamKeyOf(conversation, s.live.n));
  return { n: s.n, live: null, keys };
}

/** The streaming row's key (null when nothing streams) and every turn's key. State set during render (not a ref): React
 *  renders again at once, before anything is committed, and StrictMode's second render computes the same. */
export function useStreamKeys(messages: readonly Turn[], streaming: boolean, conversation: string) {
  const [state, setState] = useState<StreamKeys>(NO_STREAMS);
  const next = advanceStreamKeys(state, messages, streaming, conversation);
  if (next !== state) setState(next);
  return {
    streamKey: next.live ? streamKeyOf(conversation, next.live.n) : null,
    keyOf: (m: Turn) => next.keys.get(m.id) ?? m.id,
  };
}
