// @vitest-environment jsdom
/**
 * #715: the hold screen a new local account waits on while the backend copies
 * the sample dataset onto it. It polls GET /api/auth/local-seed and draws the
 * shared seed components (docs/design/seed-unification.md): pending is
 * "Waiting to start", seeding shows the stages, `ready` shows a brief Ready
 * and goes to the dashboard, `failed` shows why (raw detail behind Show
 * details), the attempt and the next retry, Retry now (POST local_demo) and a
 * way on to onboarding (while still polling: the backend retries on a
 * backoff), and a non-local backend (404) never holds anyone here.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

const replace = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push }) }));

const refreshProfile = vi.fn().mockResolvedValue(undefined);
const markOnboarded = vi.fn();
vi.mock('@/context/UserContext', () => ({
  useUser: () => ({ refreshProfile, markOnboarded, userName: 'Ada Lovelace' }),
}));

import SettingUpPage from './page';

type Answer = { status: number; body: unknown };

const DEMO_SOURCE = {
  key: 'local_demo', kind: 'demo', label: 'Sapling demo', blurb: 'The local demo semester.',
  courses: [{ code: 'CS 101', name: 'Intro to CS' }], contents: { concepts: 40, flashcards: 50 }, local_only: true,
};

/** Status answers in order (the last repeats); the sources list and POST answer separately. */
function stubAnswers(...answers: Answer[]) {
  const queue = [...answers];
  const respond = (a: Answer) => ({
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
    headers: new Headers(),
    json: async () => a.body,
    text: async () => JSON.stringify(a.body),
  }) as unknown as Response;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/local-seed/sources') return respond({ status: 200, body: { sources: [DEMO_SOURCE] } });
    if (init?.method === 'POST') return respond(postAnswer);
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return respond(next);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
let postAnswer: Answer = { status: 202, body: { state: 'seeding', source: 'local_demo' } };
const statusCalls = (m: ReturnType<typeof vi.fn>) =>
  m.mock.calls.filter(([u, i]) => u === '/api/auth/local-seed' && !(i as RequestInit | undefined)?.method).length;

/** vitest.setup.ts answers reduced motion = true; these tests default to
 *  motion allowed, so Ready moves on by itself. */
function setReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', ((q: string) => ({
    matches: reduced && q.includes('prefers-reduced-motion'), media: q, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia);
}

describe('#715 setting-up hold screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setReducedMotion(false);
    postAnswer = { status: 202, body: { state: 'seeding', source: 'local_demo' } };
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says what is happening, for which account, and what it adds while it waits', async () => {
    stubAnswers({ status: 200, body: { state: 'pending' } });
    render(<SettingUpPage />);
    const gate = screen.getByTestId('setup-gate');
    expect(gate.textContent).toContain('Setting up your sample data');
    expect(gate.textContent).toContain('Ada Lovelace');
    expect(screen.getByRole('img', { name: 'Sapling' })).toBeTruthy();
    // Pending is not seeding: every step is still to do.
    expect(screen.getByTestId('setup-progress-status').textContent).toBe('Waiting to start');
    expect((await screen.findByTestId('setup-source')).textContent).toContain('Sapling demo');
    expect(screen.getByTestId('setup-source-contents').textContent).toContain('40 concepts');
    expect(screen.queryByTestId('setup-error')).toBeNull();
  });

  it('shows the stage a seeding run is on, and changes its live text per stage', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubAnswers(
      { status: 200, body: { state: 'seeding', stage: 'courses', started_at: new Date().toISOString() } },
      { status: 200, body: { state: 'seeding', stage: 'study', started_at: new Date().toISOString() } },
    );
    render(<SettingUpPage />);
    const live = screen.getByTestId('setup-progress-status');
    await waitFor(() => expect(live.textContent).toBe('Step 3 of 6: Enrolling in courses'));
    expect(screen.getByTestId('setup-progress-steps').getAttribute('aria-busy')).toBe('true');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await waitFor(() => expect(screen.getByTestId('setup-progress-status').textContent).toBe('Step 5 of 6: Writing quizzes, flashcards, guides and tutor history'));
    // The region was on the page before its text changed.
    expect(screen.getByTestId('setup-progress-status')).toBe(live);
  });

  it('polls until the seed is ready, shows Ready briefly, then goes to the dashboard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubAnswers(
      { status: 200, body: { state: 'pending' } },
      { status: 200, body: { state: 'seeding' } },
      { status: 200, body: { state: 'ready', result: { source: 'local_demo', wiped: {}, created: { enrollments: 3, notes: 12 } } } },
    );
    render(<SettingUpPage />);
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(2));
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    const ready = await screen.findByTestId('setup-ready');
    expect(ready.textContent).toContain('Added 15 items');
    expect(screen.getByTestId('setup-gate').textContent).toContain('Your sample data is ready');
    // The seed completed onboarding server-side; the context re-reads /me,
    // and the shell's onboarding gate is told before the dashboard opens.
    expect(refreshProfile).toHaveBeenCalled();
    expect(markOnboarded).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(markOnboarded.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]);
    expect(replace).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/auth/local-seed');
    expect(init.credentials).toBe('include');
  });

  it('goes to the dashboard at once from Ready', async () => {
    stubAnswers({ status: 200, body: { state: 'ready' } });
    render(<SettingUpPage />);
    fireEvent.click(await screen.findByTestId('setup-dashboard'));
    expect(replace).toHaveBeenCalledWith('/dashboard');
  });

  it('waits for "Go to dashboard" when the reader prefers reduced motion', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setReducedMotion(true);
    try {
      stubAnswers({ status: 200, body: { state: 'ready' } });
      render(<SettingUpPage />);
      const ready = await screen.findByTestId('setup-ready');
      expect(ready.textContent).not.toContain('Opening your dashboard');
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(replace).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('setup-dashboard'));
      expect(replace).toHaveBeenCalledWith('/dashboard');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the error, the attempt, the next retry, its details and a way on when the seed failed', async () => {
    stubAnswers({
      status: 200,
      body: { state: 'failed', error: 'The sample data could not be copied.', error_detail: 'RuntimeError: boom', attempt: 2, retry_in_s: 30 },
    });
    render(<SettingUpPage />);
    await waitFor(() => expect(screen.getByTestId('setup-error').textContent).toBe('The sample data could not be copied.'));
    const failed = screen.getByTestId('setup-failed');
    expect(failed.getAttribute('role')).toBe('alert');
    await waitFor(() => expect(failed.textContent).toMatch(/Attempt 2 · Next automatic retry in (30|29) s/));
    fireEvent.click(screen.getByTestId('setup-failed-details-toggle'));
    expect(screen.getByTestId('setup-failed-details').textContent).toBe('RuntimeError: boom');
    fireEvent.click(screen.getByTestId('setup-continue'));
    expect(push).toHaveBeenCalledWith('/onboarding');
    expect(replace).not.toHaveBeenCalled();
  });

  it('retries now with the local demo, and follows the run', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubAnswers(
      { status: 200, body: { state: 'failed', error: 'boom', retry_in_s: null } },
      { status: 200, body: { state: 'seeding', stage: 'wipe' } },
    );
    render(<SettingUpPage />);
    await screen.findByTestId('setup-error');
    expect(screen.getByTestId('setup-failed').textContent).toContain('No automatic retry is scheduled');
    await act(async () => { fireEvent.click(screen.getByTestId('setup-retry')); });
    const post = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === 'POST')!;
    expect(post[0]).toBe('/api/auth/local-seed');
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({ source: 'local_demo' });
    expect(await screen.findByTestId('setup-progress')).toBeTruthy();
    // The way out stays on screen through the retry.
    expect(screen.getByTestId('setup-continue')).toBeTruthy();
  });

  it('says so when a retry finds a run already going', async () => {
    postAnswer = { status: 409, body: { detail: 'A seed is already running.' } };
    stubAnswers({ status: 200, body: { state: 'failed', error: 'boom' } });
    render(<SettingUpPage />);
    await screen.findByTestId('setup-error');
    await act(async () => { fireEvent.click(screen.getByTestId('setup-retry')); });
    await waitFor(() => expect(screen.getByTestId('setup-failed').textContent).toContain('A run is already going'));
  });

  it('keeps polling after a failure, since the backend retries, and moves on once ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubAnswers(
      { status: 200, body: { state: 'failed', error: 'RuntimeError: boom' } },
      { status: 200, body: { state: 'seeding' } },
      { status: 200, body: { state: 'ready' } },
    );
    render(<SettingUpPage />);
    await waitFor(() => expect(screen.getByTestId('setup-error')).toBeTruthy());
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(2));
    // A retry in flight does not take the way out away mid-read.
    expect(screen.getByTestId('setup-continue')).toBeTruthy();
    expect(screen.getByTestId('setup-retrying').textContent).toContain('The last attempt failed');
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await screen.findByTestId('setup-ready');
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(refreshProfile).toHaveBeenCalled();
  });

  it('never holds anyone on a non-local backend (404)', async () => {
    stubAnswers({ status: 404, body: { detail: 'Not Found' } });
    render(<SettingUpPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/onboarding'));
  });

  it('sends a signed-out visitor to the landing page (401)', async () => {
    stubAnswers({ status: 401, body: { detail: 'Not authenticated' } });
    render(<SettingUpPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('keeps polling through a transient failure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubAnswers(
      { status: 502, body: {} },
      { status: 200, body: { state: 'ready' } },
    );
    render(<SettingUpPage />);
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    await screen.findByTestId('setup-ready');
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('stops polling once it unmounts', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubAnswers({ status: 200, body: { state: 'pending' } });
    const { unmount } = render(<SettingUpPage />);
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(1));
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(statusCalls(fetchMock)).toBe(1);
  });
});
