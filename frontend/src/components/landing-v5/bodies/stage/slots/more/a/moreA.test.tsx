// @vitest-environment jsdom
/**
 * The index and its one live pane: a real tab list (one tab in the tab
 * order, the arrows and Home / End choose and move focus, wrapping), each
 * tab wired to its panel; the phone's disclosures; the flashcards pane
 * driving the app's own review without the account (a rating moves it on
 * and calls no API) and taking the page's keys only when asked; the grades
 * pane's predictor moving the bar; and the fixtures agreeing with the
 * stage's week (Exam 2 three days out, 82.9% so far).
 */
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', async () => (await import('@/test-utils/mockNextDynamic')).mockNextDynamicModule());
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  rateFlashcard: vi.fn(() => Promise.reject(new Error('the landing must not rate'))),
  deleteFlashcard: vi.fn(() => Promise.reject(new Error('the landing must not delete'))),
}));
vi.mock('./GuidePane', () => ({ GuidePane: () => <div data-testid="guide-stub" /> }));

import { ToastProvider } from '@/components/ToastProvider';
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import { daysBetween } from '@/components/calendar/v2/calendarModel';
import { rateFlashcard } from '@/lib/api';
import { CALENDAR_ITEMS } from '@/lib/landing/slots/more-a/calendar';
import { SAMPLE_DECK } from '@/lib/landing/slots/more-a/cards';
import { GRADE_ASSIGNMENTS, GRADE_CATEGORIES, STARTING_SCORES } from '@/lib/landing/slots/more-a/grades';
import { TODAY } from '@/lib/landing/slots/more-a/semester';
import { CardsPane } from './CardsPane';
import { GradesPane } from './GradesPane';
import { ToolTabs } from './ToolTabs';
import { TOOLS, toolForKey } from './tools';
import { HOLD_MS, useShownPane } from './useShownPane';

afterEach(cleanup);

const tabs = () => screen.getAllByRole('tab');

describe('the tool index', () => {
  it('is one horizontal tab row, one tab in the tab order, each wired to its panel', () => {
    render(<ToastProvider><ToolTabs /></ToastProvider>);
    const list = screen.getByRole('tablist');
    expect(list.getAttribute('aria-orientation')).toBe('horizontal');
    expect(tabs().map((t) => t.textContent)).toEqual(TOOLS.map((t) => t.name));
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    for (const tab of tabs()) {
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!;
      expect(panel.getAttribute('role')).toBe('tabpanel');
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
    }
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('shows only the chosen tool’s line, and describes the chosen tab with it', () => {
    render(<ToastProvider><ToolTabs /></ToastProvider>);
    const line = (i: number) => document.getElementById(tabs()[i].getAttribute('aria-describedby') ?? '');
    expect(line(0)?.textContent).toBe(TOOLS[0].line);
    expect(screen.queryByText(TOOLS[2].line)).toBeNull();
    fireEvent.click(tabs()[2]);
    expect(line(2)?.textContent).toBe(TOOLS[2].line);
    expect(tabs()[0].getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText(TOOLS[0].line)).toBeNull();
  });

  it('chooses with Left / Right, Home and End, moving focus and wrapping; Up / Down stay the page’s', () => {
    render(<ToastProvider><ToolTabs /></ToastProvider>);
    act(() => tabs()[0].focus());
    fireEvent.keyDown(tabs()[0], { key: 'ArrowRight' });
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs()[1]);
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
    fireEvent.keyDown(tabs()[1], { key: 'ArrowDown' });
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs()[1], { key: 'End' });
    expect(document.activeElement).toBe(tabs()[4]);
    fireEvent.keyDown(tabs()[4], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs()[0]);
    fireEvent.keyDown(tabs()[0], { key: 'ArrowLeft' });
    expect(tabs()[4].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs()[4], { key: 'Home' });
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('shows the chosen pane only, once it is drawn, in one frame surface; hidden panes are inert', async () => {
    render(<ToastProvider><ToolTabs /></ToastProvider>);
    const panelOf = (i: number) => document.getElementById(tabs()[i].getAttribute('aria-controls')!)!;
    expect(screen.getAllByTestId('more-a-pane')).toHaveLength(1);
    expect(panelOf(0).dataset.on).toBe('true');
    expect(panelOf(3).dataset.on).toBe('false');
    expect(panelOf(3).hasAttribute('inert')).toBe(true);
    expect(within(panelOf(3)).queryByRole('group')).toBeNull();
    fireEvent.click(tabs()[3]);
    expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(panelOf(3).dataset.on).toBe('true'), { timeout: HOLD_MS + 500 });
    expect(panelOf(0).dataset.on).toBe('false');
    expect(panelOf(0).hasAttribute('inert')).toBe(true);
    expect(within(panelOf(3)).getByRole('group', { name: 'Grades' })).toBeTruthy();
  });

  it('maps keys to tools, and leaves every other key alone', () => {
    expect(toolForKey('ArrowRight', 0)).toBe(1);
    expect(toolForKey('ArrowLeft', 0)).toBe(TOOLS.length - 1);
    expect(toolForKey('ArrowDown', 0)).toBeNull();
    expect(toolForKey('Enter', 2)).toBeNull();
    expect(toolForKey(' ', 2)).toBeNull();
  });
});

describe('the shown pane', () => {
  it('keeps the old pane up until the new one is drawn, or HOLD_MS has passed', () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ active }) => useShownPane(active, 5), { initialProps: { active: 0 } });
      expect(result.current.shown).toBe(0);
      rerender({ active: 2 });
      expect(result.current.shown).toBe(0);
      act(() => result.current.onReady[2]());
      expect(result.current.shown).toBe(2);
      rerender({ active: 4 });
      expect(result.current.shown).toBe(2);
      act(() => vi.advanceTimersByTime(HOLD_MS));
      expect(result.current.shown).toBe(4);
      rerender({ active: 2 });
      expect(result.current.shown).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the flashcards pane', () => {
  const pane = (keys: boolean) => render(<ToastProvider><CardsPane keys={keys} /></ToastProvider>);

  it('reviews the sample deck with the real review, and a rating saves nothing', async () => {
    pane(false);
    expect(screen.getByText(`Card 1 of ${SAMPLE_DECK.length}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('flashcards-card'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /easy/i }));
    });
    expect(rateFlashcard).not.toHaveBeenCalled();
    expect(screen.getByText(`Card 2 of ${SAMPLE_DECK.length}`)).toBeTruthy();
  });

  it('takes Space only while it holds the keys', () => {
    const { rerender } = pane(false);
    const card = screen.getByTestId('flashcards-card');
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(card.dataset.flipped).toBe('false');
    rerender(<ToastProvider><CardsPane keys /></ToastProvider>);
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(screen.getByTestId('flashcards-card').dataset.flipped).toBe('true');
  });
});

describe('the grades pane', () => {
  const pct = (hyp: ReadonlyMap<string, { earned: number; possible: number }>) =>
    `${projectGrade(
      GRADE_CATEGORIES,
      GRADE_ASSIGNMENTS.map((a) => {
        const h = hyp.get(a.id);
        return h && a.points_earned === null ? { ...a, points_earned: h.earned, points_possible: h.possible } : a;
      }),
    )!.current.toFixed(1)}%`;

  it('starts on its sample scores, so the sliders and the bar agree, and a higher score raises the grade', () => {
    render(<GradesPane />);
    const start = pct(STARTING_SCORES);
    expect(start).toBe('84.2%');
    expect(screen.getByText(start)).toBeTruthy();
    const exam2 = screen.getByRole('slider', { name: 'Exam 2 score' });
    expect((exam2 as HTMLInputElement).value).toBe('88');
    fireEvent.change(exam2, { target: { value: '95' } });
    const up = pct(new Map(STARTING_SCORES).set('ma242-exam2', { ...STARTING_SCORES.get('ma242-exam2')!, earned: 95 }));
    expect(parseFloat(up)).toBeGreaterThan(parseFloat(start));
    expect(screen.getByText(up)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /reset all/i }));
    expect(screen.getByText(start)).toBeTruthy();
  });

  it('names every control it offers', () => {
    render(<GradesPane />);
    expect(screen.getByRole('slider', { name: 'Final exam score' })).toBeTruthy();
    expect(screen.getByRole('spinbutton', { name: 'Exam 2 points earned' })).toBeTruthy();
  });
});

describe('the copy', () => {
  it('never says cards come back on a schedule (the app has no review scheduler)', () => {
    const cards = TOOLS.find((t) => t.key === 'cards')!;
    expect(cards.line).not.toMatch(/schedul|forget|come back|spaced/i);
  });
});

describe('the fixtures', () => {
  it('stand on the stage’s Saturday: Exam 2 three days out, a B so far', () => {
    const exam = CALENDAR_ITEMS.find((i) => i.kind === 'Exam')!;
    expect(exam.course).toBe('MA 242');
    expect(daysBetween(TODAY, exam.day)).toBe(3);
    expect(TODAY.getDay()).toBe(6);
    expect(projectGrade(GRADE_CATEGORIES, GRADE_ASSIGNMENTS)?.current.toFixed(1)).toBe('82.9');
  });
});
