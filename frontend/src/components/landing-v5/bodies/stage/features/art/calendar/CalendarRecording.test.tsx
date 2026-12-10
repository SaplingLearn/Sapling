// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ContextType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext } from '@/context/UserContext';
import { EXAM_2_ID } from '@/lib/landing/features/calendar';
import { CALENDAR_LABEL, CalendarRecording } from './CalendarRecording';
import { CALENDAR_SAMPLE } from './sample';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CalendarRecording', () => {
  it('is one inert picture, named', () => {
    render(<CalendarRecording playing={false} />);
    const picture = screen.getByRole('img', { name: CALENDAR_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
  });

  it('at rest shows the app calendar full: Exam 2 in Next week with its readiness', () => {
    render(<CalendarRecording playing={false} />);
    const row = screen.getByTestId(`calendar-item-${EXAM_2_ID}`);
    expect(within(row).getByText('Exam 2')).toBeTruthy();
    expect(within(row).getByTestId('calendar-readiness').textContent).toContain('1 of 4 concepts ready');
    expect(screen.getByTestId('calendar-group-calendar-next-h')).toBeTruthy();
  });

  it('playing, it starts from the empty calendar, waiting for the syllabus', () => {
    render(<CalendarRecording playing />);
    expect(screen.getByTestId('calendar-empty')).toBeTruthy();
    expect(screen.getByTestId('calendar-empty-import')).toBeTruthy();
  });

  it('reads nothing: no request leaves, whoever is signed in', () => {
    const fetch = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetch);
    // A visitor who is signed in: the recording still sees no one.
    const visitor = { userId: 'user_visitor', userReady: true, isAuthenticated: true } as ContextType<typeof UserContext>;
    render(
      <UserContext.Provider value={visitor}>
        <CalendarRecording playing={false} />
      </UserContext.Provider>,
    );
    fireEvent.click(screen.getByText('Exam 2', { selector: 'button' }));
    expect(screen.getByTestId(`calendar-expanded-${EXAM_2_ID}`).textContent).toContain('Covers 4 concepts');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('hands the calendar Exam 2 concepts, weakest first', () => {
    expect(CALENDAR_SAMPLE.coverage[EXAM_2_ID].map((c) => c.name)).toEqual(['Diagonalization', 'Eigenvalues', 'Determinants', 'Vector spaces']);
  });
});
