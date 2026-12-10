// @vitest-environment jsdom
/**
 * The replay cursor behind the landing's tutor frames: it can open part way
 * in, pause and carry on from the same word, jump to the end, and start
 * again. (The shipped stack's own replay tests, stack/stack.test.tsx, pin
 * the from-the-start behaviour.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { replayLength, tokensOf, useReplay, type ReplayTurn } from './replay';
import { THREAD_SESSIONS } from './threadSessions';

const TURNS: ReplayTurn[] = [
  { role: 'assistant', text: 'What does A do to v?' },
  { role: 'user', text: 'It stretches it.' },
  { role: 'assistant', text: 'By which factor, and why?' },
  { role: 'user', text: 'Two.' },
  { role: 'assistant', text: 'Yes.' },
];

describe('useReplay', () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    vi.useFakeTimers();
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = realMatchMedia;
  });
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('opens with the first exchange already said, and says nothing more until it runs', async () => {
    const { result } = renderHook(() => useReplay(false, TURNS, 2));
    expect(result.current.messages.map((m) => m.content)).toEqual([TURNS[0].text, TURNS[1].text]);
    await tick(20000);
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.done).toBe(false);
  });

  it('pauses mid-line and carries on from the same word', async () => {
    const { result, rerender } = renderHook(({ run }) => useReplay(run, TURNS, 2), { initialProps: { run: true } });
    await tick(450 + 750 + 42);
    const said = result.current.streaming;
    expect(said).toMatch(/^By which/);
    rerender({ run: false });
    await tick(5000);
    expect(result.current.streaming).toBe(said);
    rerender({ run: true });
    await tick(replayLength(TURNS, 2));
    expect(result.current.done).toBe(true);
    expect(result.current.streaming).toBeNull();
    expect(result.current.messages.map((m) => m.content)).toEqual(TURNS.map((t) => t.text));
  });

  it('jumps to the end, and starts again from its opening', async () => {
    const { result } = renderHook(() => useReplay(true, TURNS, 2));
    act(() => result.current.finish());
    expect(result.current.done).toBe(true);
    expect(result.current.messages).toHaveLength(TURNS.length);
    act(() => result.current.restart());
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.done).toBe(false);
  });

  it('opens finished when asked, and finishes at once when asked later (a step entered late or scrolled past)', async () => {
    const opened = renderHook(() => useReplay(false, TURNS, 2, { finished: true }));
    expect(opened.result.current.done).toBe(true);
    expect(opened.result.current.messages).toHaveLength(TURNS.length);
    const { result, rerender } = renderHook(({ finished }) => useReplay(true, TURNS, 2, { finished }), { initialProps: { finished: false } });
    await tick(450 + 750 + 42);
    expect(result.current.streaming).toMatch(/^By which/);
    rerender({ finished: true });
    await tick(20);
    expect(result.current.done).toBe(true);
    expect(result.current.streaming).toBeNull();
  });

  it('never shows maths half-typed: every streamed prefix holds whole $…$ and $$…$$ spans', async () => {
    const turns: ReplayTurn[] = [{ role: 'assistant', text: 'So $(2 - \\lambda)^2 - 1 = 0$ gives $$\\lambda = 1 \\text{ or } 3$$ for $A$.' }];
    const { result } = renderHook(() => useReplay(true, turns, 0));
    const seen: string[] = [];
    for (let i = 0; i < 20 && !result.current.done; i++) {
      await tick(i === 0 ? 450 + 750 : 42);
      if (result.current.streaming) seen.push(result.current.streaming);
    }
    expect(seen.length).toBeGreaterThan(2);
    for (const prefix of seen) expect((prefix.match(/\$/g) ?? []).length % 2).toBe(0);
  });

  it('knows its own length', () => {
    const words = (i: number) => TURNS[i].text.split(' ').length;
    expect(replayLength(TURNS, 4)).toBe(450 + 750 + words(4) * 42);
    expect(replayLength(TURNS, 3)).toBe(1100 + 450 + 750 + words(4) * 42);
  });
});

describe('tokensOf', () => {
  it('splits at spaces outside maths only, and joins back to the text exactly', () => {
    expect(tokensOf('It is $\\lambda = 2$, with $(1, 0)$.')).toEqual(['It ', 'is ', '$\\lambda = 2$, ', 'with ', '$(1, 0)$.']);
    expect(tokensOf('Then $$a b$$ and \\$5 here')).toEqual(['Then ', '$$a b$$ ', 'and ', '\\$5 ', 'here']);
    for (const session of THREAD_SESSIONS) {
      for (const turn of session.turns) {
        const tokens = tokensOf(turn.text);
        expect(tokens.join('')).toBe(turn.text);
        for (const token of tokens) expect((token.replace(/\\\$/g, '').match(/\$/g) ?? []).length % 2).toBe(0);
      }
    }
  });
});
