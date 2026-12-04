// @vitest-environment jsdom
/**
 * The guardrails band: its copy says something the FAQ below it does not,
 * its exchange keeps the tutor's own rules (a Socratic turn ends on a
 * question, the graded answer is never said), and the replay is one
 * control, Pause, Play, then Play again, with focus kept on it, a log that
 * does not announce itself, and under reduced motion the whole exchange
 * still, with no control.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', async () => (await import('@/test-utils/mockNextDynamic')).mockNextDynamicModule());

import { FAQS } from '@/lib/landing/content';
import { replayLength } from '@/lib/landing/replay';
import { __resetReducedMotionStoreForTests } from '@/lib/usePrefersReducedMotion';
import { CLAIMS, EXCHANGE, EXCHANGE_OPENING, GUARDRAILS_STATEMENT, REPLAY_NOTE } from '@/lib/landing/slots/trust-a/guardrails';
import { Exchange } from './ProofFrame';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const panelText = () => screen.getByTestId('guardrails-panel').textContent ?? '';
const control = () => screen.getByTestId('guardrails-replay');
const name = () => control().getAttribute('aria-label');
const state = () => screen.getByTestId('guardrails-panel').dataset.replay;

describe('the guardrails copy', () => {
  it('is one statement and three one-sentence claims, none of them the FAQ’s words', () => {
    expect(GUARDRAILS_STATEMENT).not.toMatch(/teaches|homework/i);
    expect(CLAIMS).toHaveLength(3);
    for (const c of [GUARDRAILS_STATEMENT, ...CLAIMS.map((x) => x.text)]) {
      for (const f of FAQS) expect(f.a).not.toContain(c.replace(/\.$/, ''));
    }
    CLAIMS.forEach((c) => expect(c.text.match(/[.?!]/g)).toHaveLength(1));
  });

  it('keeps the tutor’s rules: each tutor turn ends on a question, the graded answer is never said', () => {
    const tutor = EXCHANGE.filter((t) => t.role === 'assistant');
    expect(tutor.length).toBeGreaterThan(0);
    tutor.forEach((t) => expect(t.text.trim().endsWith('?')).toBe(true));
    // A = [[4, 1], [2, 3]] has eigenvalues 2 and 5.
    tutor.forEach((t) => expect(t.text).not.toMatch(/\\lambda = [25]\b/));
    expect(EXCHANGE[0].role).toBe('user');
    expect(EXCHANGE_OPENING).toBe(1);
  });
});

/** Motion allowed: the setup file's stub says reduced. */
function allowMotion() {
  const real = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({ ...real(query), matches: false })) as typeof window.matchMedia;
    __resetReducedMotionStoreForTests();
  });
  afterEach(() => {
    window.matchMedia = real;
    __resetReducedMotionStoreForTests();
  });
}

describe('the replay', () => {
  allowMotion();

  it('starts with the request said, and says what it is', () => {
    render(<Exchange stage="near" />);
    expect(screen.getByTestId('guardrails-replayed').textContent).toContain(REPLAY_NOTE);
    expect(screen.getByTestId('guardrails-panel').textContent).toContain('problem 4');
    expect(screen.getByTestId('guardrails-panel').textContent).not.toContain('That one is graded');
    expect(screen.getByTestId('guardrails-panel').querySelector('[role="log"]')?.getAttribute('aria-live')).toBe('off');
  });

  it('pauses, plays and plays again from one button that keeps focus', async () => {
    vi.useFakeTimers();
    render(<Exchange stage="visible" />);
    expect(name()).toBe('Pause');
    control().focus();
    fireEvent.click(control());
    expect(state()).toBe('paused');
    expect(name()).toBe('Play');
    const said = panelText();
    await tick(3000);
    expect(panelText()).toBe(said);
    fireEvent.click(control());
    expect(state()).toBe('playing');
    for (let ms = 0; ms < replayLength(EXCHANGE, EXCHANGE_OPENING) + 2000; ms += 250) await tick(250);
    expect(state()).toBe('done');
    expect(name()).toBe('Play again');
    expect(document.activeElement).toBe(control());
    fireEvent.click(control());
    expect(state()).toBe('playing');
    expect(panelText()).not.toContain('(4 − λ)(3 − λ)');
  });

  it('pauses while the AI disclaimer is opened', () => {
    render(<Exchange stage="visible" />);
    const chip = document.querySelector('[data-ai-chip] button') as HTMLElement;
    fireEvent.click(chip);
    expect(state()).toBe('paused');
  });

  it('shows the whole exchange still under reduced motion, with no control', () => {
    render(<Exchange stage="static" />);
    expect(screen.queryByTestId('guardrails-replay')).toBeNull();
    expect(panelText()).toContain('(4 − λ)(3 − λ) − 2 = 0');
    expect(screen.getByTestId('guardrails-panel').querySelector('[role="log"]')?.children).toHaveLength(EXCHANGE.length);
  });
});
