'use client';

/**
 * The Tutor card's conversation as the recording plays it (./shots): the
 * state the app's chat panel (components/chat/ChatPanel) is handed, moved
 * on by the reel's acts. Typing seeds the composer a few letters at a time
 * through the panel's own `draftSeed`; what the student sends arrives
 * through the panel's own `onSend` (the reel clicks Send); the tutor's
 * reply streams through the panel's `streamingText` and its activity trail
 * through `streamingActivity`, a few words at a time, and is saved in the
 * log when it ends, as a finished stream is. No network, nothing stored.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';
import { tokensOf } from '@/lib/landing/replay';
import { TUTOR_ANSWER, TUTOR_FOLLOW_UP, TUTOR_OPENING, TUTOR_QUESTION, TUTOR_REPLY, tutorSearchRow } from '@/lib/landing/features/tutor';
import type { TutorActivityRow } from '@/lib/tutorActivity';
import { REPLY_MS, STREAM_TICK_MS, TUTOR_ACTS, TYPE_MS, TYPE_TICK_MS } from './shots';

const OPENING: ChatMsg[] = TUTOR_OPENING.map((t, i) => ({ id: `opening-${i}`, role: t.role, content: t.text }));

/** A line being typed into the composer, or a reply being streamed. */
interface Run {
  text: string;
  ms: number;
}

interface Reply extends Run {
  id: string;
  activity?: TutorActivityRow[];
}

export interface TutorTake {
  messages: ChatMsg[];
  draft: { text: string; key: number };
  streaming: string | null;
  activity: TutorActivityRow[] | undefined;
  /** The panel's onSend: the student's message, into the log. */
  send: (text: string) => void;
  /** A reel act by name (./shots TUTOR_ACTS). */
  act: (name: string) => void;
  /** Back to the first frame. */
  reset: () => void;
}

/** How much of `count` pieces is out after `tick` of `ms / every` ticks. */
const shownAt = (tick: number, count: number, ms: number, every: number) => Math.min(count, Math.ceil((tick / Math.max(1, ms / every)) * count));

export function useTutorTake(): TutorTake {
  const [messages, setMessages] = useState<ChatMsg[]>(OPENING);
  const [draft, setDraft] = useState({ text: '', key: 0 });
  const [typing, setTyping] = useState<Run | null>(null);
  const [replying, setReplying] = useState<Reply | null>(null);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [activity, setActivity] = useState<TutorActivityRow[] | undefined>(undefined);

  // Typing: the composer's text grows a few letters a tick.
  useEffect(() => {
    if (!typing) return;
    let tick = 0;
    const id = setInterval(() => {
      tick += 1;
      const n = shownAt(tick, typing.text.length, typing.ms, TYPE_TICK_MS);
      setDraft((d) => ({ text: typing.text.slice(0, n), key: d.key + 1 }));
      if (n >= typing.text.length) {
        clearInterval(id);
        setTyping(null);
      }
    }, TYPE_TICK_MS);
    return () => clearInterval(id);
  }, [typing]);

  // Streaming: the reply arrives a few words a tick, then is saved in the
  // log with its trail, as a finished stream is (the panel keeps its row).
  useEffect(() => {
    if (!replying) return;
    const tokens = tokensOf(replying.text);
    let tick = 0;
    const id = setInterval(() => {
      tick += 1;
      const n = shownAt(tick, tokens.length, replying.ms, STREAM_TICK_MS);
      if (n < tokens.length) {
        setStreaming(tokens.slice(0, n).join(''));
        return;
      }
      clearInterval(id);
      setMessages((now) => [...now, { id: replying.id, role: 'assistant', content: replying.text, activity: replying.activity }]);
      setStreaming(null);
      setActivity(undefined);
      setReplying(null);
    }, STREAM_TICK_MS);
    return () => clearInterval(id);
  }, [replying]);

  const send = useCallback((text: string) => {
    setMessages((now) => [...now, { id: `you-${now.length}`, role: 'user', content: text }]);
    // The stream opens: "Thinking…" until something arrives.
    setStreaming('');
    setActivity(undefined);
  }, []);

  const act = useCallback((name: string) => {
    switch (name) {
      case TUTOR_ACTS.typeQuestion:
        return setTyping({ text: TUTOR_QUESTION, ms: TYPE_MS.question });
      case TUTOR_ACTS.typeAnswer:
        return setTyping({ text: TUTOR_ANSWER, ms: TYPE_MS.answer });
      case TUTOR_ACTS.search:
        return setActivity([tutorSearchRow(false)]);
      case TUTOR_ACTS.found:
        return setActivity([tutorSearchRow(true)]);
      case TUTOR_ACTS.reply:
        return setReplying({ id: 'reply', text: TUTOR_REPLY, ms: REPLY_MS.reply, activity: [tutorSearchRow(true)] });
      case TUTOR_ACTS.followUp:
        return setReplying({ id: 'follow-up', text: TUTOR_FOLLOW_UP, ms: REPLY_MS.followUp });
    }
  }, []);

  const reset = useCallback(() => {
    setMessages(OPENING);
    setDraft({ text: '', key: 0 });
    setTyping(null);
    setReplying(null);
    setStreaming(null);
    setActivity(undefined);
  }, []);

  return { messages, draft, streaming, activity, send, act, reset };
}
