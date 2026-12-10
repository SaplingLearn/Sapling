// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TUTOR_ANSWER, TUTOR_FOLLOW_UP, TUTOR_OPENING, TUTOR_QUESTION, TUTOR_REPLY, TUTOR_SOURCE } from '@/lib/landing/features/tutor';
import { TUTOR_ACTS } from './shots';
import { TUTOR_RECORDING_LABEL, TutorRecording } from './TutorRecording';
import { useTutorTake } from './useTutorTake';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TutorRecording', () => {
  it('is one inert picture of the Tutor screen: its sidebar, the chat’s bar, the conversation and the composer', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<TutorRecording playing={false} />);
    const picture = screen.getByRole('img', { name: TUTOR_RECORDING_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
    expect(screen.getByTestId('tutor-sidebar')).toBeTruthy();
    expect(screen.getByTestId('tutor-side-chat-sample-chat-eigenvalues').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('tutor-session-title').textContent).toBe('Eigenvalues');
    expect(screen.getByTestId('tutor-crumb-course').textContent).toBe('MA 242');
    expect(screen.getByTestId('tutor-messages').querySelectorAll('[data-role="user"]')).toHaveLength(
      TUTOR_OPENING.filter((t) => t.role === 'user').length,
    );
    expect(screen.getByTestId('tutor-composer')).toBeTruthy();
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('the recorded take', () => {
  it('types, sends, searches, streams the reply with its trail, and starts over', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTutorTake());
    const run = (name: string, ms = 0) => {
      act(() => result.current.act(name));
      act(() => vi.advanceTimersByTime(ms));
    };

    run(TUTOR_ACTS.typeQuestion, 1500);
    expect(result.current.draft.text).toBe(TUTOR_QUESTION);
    act(() => result.current.send(TUTOR_QUESTION));
    expect(result.current.messages.at(-1)).toMatchObject({ role: 'user', content: TUTOR_QUESTION });
    expect(result.current.streaming).toBe('');

    run(TUTOR_ACTS.search);
    expect(result.current.activity?.[0]).toMatchObject({ status: 'running', label: 'Searching your course files' });
    run(TUTOR_ACTS.found);
    expect(result.current.activity?.[0]).toMatchObject({ status: 'done', label: 'Searched your course files', detail: '1 file' });
    expect(result.current.activity?.[0].items[0]).toMatchObject({ name: TUTOR_SOURCE });

    run(TUTOR_ACTS.reply, 700);
    expect(result.current.streaming).not.toBeNull();
    expect(TUTOR_REPLY.startsWith(result.current.streaming ?? 'x')).toBe(true);
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.streaming).toBeNull();
    expect(result.current.messages.at(-1)).toMatchObject({ role: 'assistant', content: TUTOR_REPLY });
    expect(result.current.messages.at(-1)?.activity?.[0].status).toBe('done');

    run(TUTOR_ACTS.typeAnswer, 1500);
    act(() => result.current.send(result.current.draft.text));
    run(TUTOR_ACTS.followUp, 2000);
    expect(result.current.messages.slice(-2).map((m) => m.content)).toEqual([TUTOR_ANSWER, TUTOR_FOLLOW_UP]);

    act(() => result.current.reset());
    expect(result.current.messages.map((m) => m.content)).toEqual(TUTOR_OPENING.map((t) => t.text));
    expect(result.current.draft.text).toBe('');
  });
});
