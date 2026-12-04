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
import { GRADE_ASSIGNMENTS, GRADE_CATEGORIES } from '@/lib/landing/slots/more-a/grades';
import { TODAY } from '@/lib/landing/slots/more-a/semester';
import { CardsPane } from './CardsPane';
import { GradesPane } from './GradesPane';
import { ToolDisclosures } from './ToolDisclosures';
import { ToolTabs } from './ToolTabs';
import { TOOLS, toolForKey } from './tools';
import { HOLD_MS, useShownPane } from './useShownPane';

afterEach(cleanup);

const tabs = () => screen.getAllByRole('tab');

describe('the tool index on a wide window', () => {
  it('is a vertical tab list with one tab in the tab order, each wired to its panel', () => {
    render(<ToolTabs />);
    const list = screen.getByRole('tablist');
    expect(list.getAttribute('aria-orientation')).toBe('vertical');
    expect(tabs().map((t) => t.textContent)).toEqual(TOOLS.map((t) => `${t.name}${t.line}`));
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    for (const tab of tabs()) {
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!;
      expect(panel.getAttribute('role')).toBe('tabpanel');
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
    }
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('fills the chosen tool’s underline only, as the loop’s rail does', () => {
    render(<ToolTabs />);
    const fills = () => screen.getAllByTestId('more-a-fill').map((f) => f.dataset.on);
    expect(fills()).toEqual(['true', 'false', 'false', 'false', 'false']);
    fireEvent.click(tabs()[2]);
    expect(fills()).toEqual(['false', 'false', 'true', 'false', 'false']);
  });

  it('chooses with the arrows, Home and End, moving focus and wrapping', () => {
    render(<ToolTabs />);
    act(() => tabs()[0].focus());
    fireEvent.keyDown(tabs()[0], { key: 'ArrowDown' });
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs()[1]);
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
    fireEvent.keyDown(tabs()[1], { key: 'End' });
    expect(document.activeElement).toBe(tabs()[4]);
    fireEvent.keyDown(tabs()[4], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(tabs()[0]);
    fireEvent.keyDown(tabs()[0], { key: 'ArrowUp' });
    expect(tabs()[4].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs()[4], { key: 'Home' });
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('shows the chosen pane only, once it is drawn, and mounts a pane when it is first chosen', async () => {
    render(<ToolTabs />);
    const panelOf = (i: number) => document.getElementById(tabs()[i].getAttribute('aria-controls')!)!;
    expect(panelOf(0).className).toContain('visible');
    expect(panelOf(3).className).toContain('invisible');
    expect(within(panelOf(3)).queryByRole('group')).toBeNull();
    fireEvent.click(tabs()[3]);
    expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(panelOf(3).className).not.toContain('invisible'), { timeout: HOLD_MS + 500 });
    expect(panelOf(0).className).toContain('invisible');
    expect(within(panelOf(3)).getByRole('group', { name: 'Grades' })).toBeTruthy();
  });

  it('maps keys to tools, and leaves every other key alone', () => {
    expect(toolForKey('ArrowRight', 0)).toBe(1);
    expect(toolForKey('ArrowLeft', 0)).toBe(TOOLS.length - 1);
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

describe('the tool index on a phone', () => {
  it('is a disclosure per tool, study guides open, the rest opening in place', () => {
    render(<ToolDisclosures />);
    const rows = screen.getAllByRole('button', { expanded: false });
    expect(rows).toHaveLength(TOOLS.length - 1);
    const open = screen.getByRole('button', { expanded: true });
    expect(open.textContent).toContain('Study guides');
    const calendar = rows.find((b) => b.textContent?.startsWith('Calendar'))!;
    const region = document.getElementById(calendar.getAttribute('aria-controls')!)!;
    expect(region.hidden).toBe(true);
    fireEvent.click(calendar);
    expect(calendar.getAttribute('aria-expanded')).toBe('true');
    expect(region.hidden).toBe(false);
    expect(open.getAttribute('aria-expanded')).toBe('true');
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
  it('predicts with the app’s own sliders, and the bar follows', () => {
    render(<GradesPane />);
    expect(screen.getByText('82.9%')).toBeTruthy();
    const [exam2] = screen.getAllByRole('slider');
    fireEvent.change(exam2, { target: { value: '100' } });
    expect(screen.queryByText('82.9%')).toBeNull();
    expect(screen.getByText('87.5%')).toBeTruthy();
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
