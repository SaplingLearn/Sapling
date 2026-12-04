'use client';

/**
 * The stage's tutor replay: a recorded session with everything but the
 * tutor's last reply already said, and that reply played once, quickly, so
 * the panel is never caught half-typed. When asked (`run`), the tutor first
 * shows what it is doing (the chat panel's own status line: "Searching your
 * course materials…" when the reply draws on the student's notes, as the
 * real tutor shows it while it searches; else "Thinking…"), then the reply
 * arrives in a few chunks of tokens, as a stream does (lib/landing/replay
 * `tokensOf`: maths whole, never raw LaTeX half-typed), all of it within
 * about a second: one render per chunk, never one per frame.
 *
 * `finished` shows the whole session at once (a step entered late, or left
 * before the end), and so does reduced motion. `restart` plays the reply
 * again; `finish` jumps to the end. The page's pace, never the tutor's
 * real speed: the text is a recording, never a reply to the visitor.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';
import { tokensOf, type ReplayTurn } from '@/lib/landing/replay';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

/** How long the status line shows, how long the reply takes to arrive, and
 *  in how many chunks. */
export const STATUS_MS = 650;
export const ARRIVE_MS = 360;
export const CHUNKS = 6;

/** The chat panel's status line for a course-material search (components/
 *  chat/ChatPanel `tutorStepLabel('search_course_materials')`; a test holds
 *  the two together). */
export const SEARCHING = 'Searching your course materials…';
/** A reply that names the student's own material was written after a
 *  search of it. */
const NAMES_MATERIAL = /\b(?:your|the) (?:lecture \d+ )?notes\b|\blecture \d+\b/i;

export const statusFor = (reply: string): string | null => (NAMES_MATERIAL.test(reply) ? SEARCHING : null);

/** The last tutor turn: everything before it is said on arrival. */
export function lastReplyAt(turns: readonly ReplayTurn[]): number {
  for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === 'assistant') return i;
  return turns.length;
}

type Phase = 'waiting' | 'status' | 'arriving' | 'done';

export interface LastReply {
  messages: ChatMsg[];
  /** The reply as far as it has arrived ('' while the status shows), null
   *  when it is not being said. */
  streaming: string | null;
  status: string | null;
  done: boolean;
  finish: () => void;
  restart: () => void;
}

const msg = (t: ReplayTurn, i: number): ChatMsg => ({ id: `turn-${i}`, role: t.role, content: t.text });

export function useLastReply(turns: readonly ReplayTurn[], { run, finished }: { run: boolean; finished: boolean }): LastReply {
  const reduced = usePrefersReducedMotion();
  const at = lastReplyAt(turns);
  const reply = turns[at]?.text ?? '';
  const tokens = useMemo(() => tokensOf(reply), [reply]);
  const [phase, setPhase] = useState<Phase>(finished ? 'done' : 'waiting');
  const [count, setCount] = useState(0);
  const finish = useCallback(() => setPhase('done'), []);
  const restart = useCallback(() => {
    setCount(0);
    setPhase('waiting');
  }, []);

  // Finished from outside (the moment `finished` turns true; Replay still
  // plays while it stays true), or under reduced motion: the end, at once.
  const [wasFinished, setWasFinished] = useState(finished);
  let next = phase;
  if (finished !== wasFinished) {
    setWasFinished(finished);
    if (finished) next = 'done';
  }
  if (reduced) next = 'done';
  // Asked to play: the status line first.
  if (run && next === 'waiting') next = 'status';
  if (next !== phase) setPhase(next);

  useEffect(() => {
    if (phase === 'status') {
      const id = setTimeout(() => setPhase('arriving'), STATUS_MS);
      return () => clearTimeout(id);
    }
    if (phase !== 'arriving') return;
    let chunk = 0;
    const id = setInterval(() => {
      chunk += 1;
      if (chunk >= CHUNKS) setPhase('done');
      else setCount(Math.ceil((chunk / CHUNKS) * tokens.length));
    }, ARRIVE_MS / CHUNKS);
    return () => clearInterval(id);
  }, [phase, tokens.length]);

  const said = turns.slice(0, phase === 'done' ? turns.length : at).map(msg);
  // Arriving, the first chunk is there at once.
  const streaming = phase === 'status' ? '' : phase === 'arriving' ? tokens.slice(0, Math.max(count, Math.ceil(tokens.length / CHUNKS))).join('') : null;
  return { messages: said, streaming, status: phase === 'status' ? statusFor(reply) : null, done: phase === 'done', finish, restart };
}
