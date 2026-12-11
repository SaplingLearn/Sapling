'use client';

/**
 * The landing page's tutor replays: a scripted sample session, written to
 * the tutor's own rules (not captured from a live run), played back into
 * the app's own chat panel. Each student line appears whole; before a
 * tutor line there is a short pause and a "thinking" beat, then the line
 * appears a token at a time through the panel's own streaming bubble. The
 * pace is the page's (fixed waits below), not the tutor's real speed, and
 * the text is the script's: it is never a reply to the visitor, so the
 * panel's composer stays off and the frame says it is a replay.
 *
 * A token is a word with the space after it, except that maths is never
 * split: a `$…$` or `$$…$$` span (KaTeX, as the panel renders it) is one
 * token however many spaces it holds, so raw LaTeX never shows half-typed.
 *
 * The replay is a cursor (how many turns are said, how far the line being
 * said has streamed) that a loop moves on one step at a time. So it can
 * start part way in (`from`), or already finished (`finished`); pause while
 * `run` is false and carry on from the same token; jump to the end; and
 * survive being hidden and shown again with its state kept. A new `turns`
 * keeps the old cursor: key the caller by session.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';

export type ReplayTurn = { role: 'user' | 'assistant'; text: string };

/** The replay's pace, ms: the pause before a student's line, before the
 *  tutor starts, while it "thinks", and between its tokens. */
export const STUDENT_PAUSE_MS = 1100;
export const TUTOR_PAUSE_MS = 450;
export const THINKING_MS = 750;
export const WORD_MS = 42;

const SPACE = /\s/;

/** Where the token starting at `i` ends (past its trailing spaces). A `$…$`
 *  or `$$…$$` span, and a backslash escape, never end a token. */
function tokenEnd(text: string, i: number): number {
  let fence = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
    } else if (ch === '$') {
      const mark = text[i + 1] === '$' ? '$$' : '$';
      if (!fence) fence = mark;
      else if (fence === mark) fence = '';
      i += mark.length;
    } else if (!fence && SPACE.test(ch)) {
      while (i < text.length && SPACE.test(text[i])) i++;
      return i;
    } else {
      i++;
    }
  }
  return text.length;
}

/** `text` as the tokens it streams in: each a word and the spaces after it,
 *  maths whole. Joined, they are `text` exactly. */
export function tokensOf(text: string): string[] {
  const tokens: string[] = [];
  for (let at = 0; at < text.length; ) {
    const end = Math.max(at + 1, tokenEnd(text, at));
    tokens.push(text.slice(at, end));
    at = end;
  }
  return tokens;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How long the replay takes from turn `from` to the end, ms. */
export function replayLength(turns: readonly ReplayTurn[], from = 0): number {
  return turns.slice(from).reduce(
    (ms, t) => ms + (t.role === 'user' ? STUDENT_PAUSE_MS : TUTOR_PAUSE_MS + THINKING_MS + tokensOf(t.text).length * WORD_MS),
    0,
  );
}

/** `said`: turns settled in the panel. `streamed`: the line being said,
 *  null between lines, 0 while the tutor "thinks", else its tokens so far. */
interface Cursor {
  said: number;
  streamed: number | null;
}

/** The cursor one step on, and how long to wait before taking that step. */
function step(turns: readonly ReplayTurn[], c: Cursor): [Cursor, number] | null {
  const turn = turns[c.said];
  if (!turn) return null;
  if (turn.role === 'user') return [{ said: c.said + 1, streamed: null }, STUDENT_PAUSE_MS];
  const total = tokensOf(turn.text).length;
  if (c.streamed === null) return [{ said: c.said, streamed: 0 }, TUTOR_PAUSE_MS];
  if (c.streamed === 0) return [{ said: c.said, streamed: 1 }, THINKING_MS];
  if (c.streamed < total) return [{ said: c.said, streamed: c.streamed + 1 }, WORD_MS];
  return [{ said: c.said + 1, streamed: null }, WORD_MS];
}

export interface Replay {
  /** What has been said so far, as the panel's messages. */
  messages: ChatMsg[];
  /** The tutor's line as far as it has streamed ('' while it "thinks"),
   *  null between lines. */
  streaming: string | null;
  /** Everything has been said. */
  done: boolean;
  /** Jumps to the end: the whole session at once. */
  finish: () => void;
  /** Back to turn `from`, to play again. */
  restart: () => void;
}

export interface ReplayOptions {
  /** Open finished (the whole session, no motion), and finish at once
   *  whenever this turns true: a step entered late, or scrolled past. */
  finished?: boolean;
}

/**
 * Plays `turns` while `run` is true, starting with the first `from` turns
 * already said. Under reduced motion, running shows the whole session at
 * once. Key the caller by session: a new `turns` keeps the old cursor.
 */
export function useReplay(run: boolean, turns: readonly ReplayTurn[], from = 0, { finished = false }: ReplayOptions = {}): Replay {
  const opening = Math.min(from, turns.length);
  const [cursor, setCursorState] = useState<Cursor>(() => ({ said: finished ? turns.length : opening, streamed: null }));
  // The loop below reads the cursor from here, so a pause, a jump or a
  // restart is picked up where it left off; `generation` restarts the loop.
  const cursorRef = useRef(cursor);
  const [generation, setGeneration] = useState(0);
  const setCursor = useCallback((next: Cursor) => {
    cursorRef.current = next;
    setCursorState(next);
  }, []);
  const done = cursor.said >= turns.length;

  const finish = useCallback(() => {
    setCursor({ said: turns.length, streamed: null });
    setGeneration((g) => g + 1);
  }, [setCursor, turns.length]);
  const restart = useCallback(() => {
    setCursor({ said: opening, streamed: null });
    setGeneration((g) => g + 1);
  }, [setCursor, opening]);

  // Turned finished: the end, on the next frame (a press of Replay later
  // still plays it again).
  useEffect(() => {
    if (!finished || cursorRef.current.said >= turns.length) return;
    const id = requestAnimationFrame(finish);
    return () => cancelAnimationFrame(id);
  }, [finished, finish, turns.length]);

  useEffect(() => {
    if (!run) return;
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const wait = (ms: number) => new Promise<void>((resolve) => { timers.push(setTimeout(resolve, ms)); });
    void (async () => {
      if (prefersReducedMotion()) {
        await wait(0);
        if (live) setCursor({ said: turns.length, streamed: null });
        return;
      }
      for (let next = step(turns, cursorRef.current); next; next = step(turns, cursorRef.current)) {
        await wait(next[1]);
        if (!live) return;
        setCursor(next[0]);
      }
    })();
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [run, turns, generation, setCursor]);

  const messages = useMemo<ChatMsg[]>(
    () => turns.slice(0, cursor.said).map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text })),
    [turns, cursor.said],
  );
  const current = turns[cursor.said];
  const streaming =
    cursor.streamed === null || !current ? null : tokensOf(current.text).slice(0, cursor.streamed).join('').trimEnd();

  return { messages, streaming, done, finish, restart };
}
