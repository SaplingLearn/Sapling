// @vitest-environment jsdom
/**
 * The expanding index: five disclosure rows (a heading holding a button
 * with aria-expanded / aria-controls, one row open at a time, the open one
 * closing on a second press, the arrows and Home / End moving focus between
 * headers only), a row opening once its pane is drawn; the flashcards pane
 * driving the app's own review without the account (a rating moves it on
 * and calls no API) and taking the page's keys only when asked; the grades
 * pane's predictor moving the bar; and the fixtures agreeing with the
 * stage's week (Exam 2 three days out, 82.9% so far), with each row's
 * read-out worked out from them.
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
import { FIRST_OPEN, ToolIndex } from './ToolIndex';
import { READOUTS } from './readouts';
import { TOOLS, headerForKey, type ToolKey } from './tools';
import { SEEN, seenShare } from './useHeldHeader';
import { HOLD_MS, useShownPane } from './useShownPane';

afterEach(cleanup);

const headers = () => TOOLS.map((t) => screen.getByTestId(`more-a-row-${t.key}`));
const header = (key: ToolKey) => screen.getByTestId(`more-a-row-${key}`);
const describedBy = (b: HTMLElement) =>
  b.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent);
const paneOf = (b: HTMLElement) => document.getElementById(b.getAttribute('aria-controls')!)!;
const index = () => render(<ToastProvider><ToolIndex /></ToastProvider>);

describe('the expanding index', () => {
  it('is five rows, each a heading holding a disclosure button wired to its pane', () => {
    index();
    expect(screen.getAllByRole('listitem')).toHaveLength(TOOLS.length);
    headers().forEach((b, i) => {
      expect(b.closest('h3')).toBeTruthy();
      expect(b.textContent).toContain(TOOLS[i].name);
      expect(describedBy(b)).toEqual([TOOLS[i].line, READOUTS[TOOLS[i].key]]);
      const pane = paneOf(b);
      expect(pane.getAttribute('role')).toBe('region');
      expect(pane.getAttribute('aria-labelledby')).toBe(b.id);
    });
    expect(headers().map((b) => b.getAttribute('aria-expanded'))).toEqual(TOOLS.map((_, i) => String(i === FIRST_OPEN)));
    expect(TOOLS[FIRST_OPEN].key).toBe('grades');
    expect(FIRST_OPEN).toBeGreaterThan(0);
    expect(FIRST_OPEN).toBeLessThan(TOOLS.length - 1);
    expect(paneOf(headers()[FIRST_OPEN]).hidden).toBe(false);
    expect(paneOf(header('library')).hidden).toBe(true);
  });

  it('opens one row at a time, once its pane is drawn, and closes the open row on a second press', async () => {
    index();
    const cards = header('cards');
    fireEvent.click(cards);
    expect(cards.getAttribute('aria-expanded')).toBe('true');
    expect(header('grades').getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(paneOf(cards).hidden).toBe(false), { timeout: HOLD_MS + 500 });
    expect(paneOf(header('grades')).hidden).toBe(true);
    expect(within(paneOf(cards)).getByText(`Card 1 of ${SAMPLE_DECK.length}`)).toBeTruthy();
    fireEvent.click(cards);
    expect(headers().every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(paneOf(cards).hidden).toBe(true);
    expect(document.activeElement === cards || document.activeElement === document.body).toBe(true);
  });

  it('mounts a pane, hidden, as its row is warmed (pointer or focus)', () => {
    index();
    const library = header('library');
    expect(paneOf(library).childElementCount).toBe(0);
    fireEvent.pointerEnter(library);
    expect(paneOf(library).childElementCount).toBe(1);
    expect(paneOf(library).hidden).toBe(true);
    expect(library.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows each row a read-out worked out from the sample', () => {
    index();
    expect(READOUTS).toEqual({
      guide: 'Exam 2 in 3 days',
      cards: `${SAMPLE_DECK.length} cards`,
      calendar: expect.stringMatching(/^\d+ due in October$/),
      grades: '82.9% B so far',
      library: '8 files',
    });
    for (const t of TOOLS) expect(screen.getByTestId(`more-a-readout-${t.key}`).textContent).toBe(READOUTS[t.key]);
    const october = CALENDAR_ITEMS.filter((i) => i.iso.startsWith('2026-10'));
    expect(READOUTS.calendar).toBe(`${october.length} due in October`);
  });

  it('moves focus between headers with the arrows, Home and End, opening nothing', () => {
    index();
    act(() => headers()[0].focus());
    fireEvent.keyDown(headers()[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(headers()[1]);
    expect(headers()[1].getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(headers()[1], { key: 'End' });
    expect(document.activeElement).toBe(headers()[4]);
    fireEvent.keyDown(headers()[4], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(headers()[0]);
    fireEvent.keyDown(headers()[0], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(headers()[4]);
    fireEvent.keyDown(headers()[4], { key: 'Home' });
    expect(document.activeElement).toBe(headers()[0]);
    expect(headers()[FIRST_OPEN].getAttribute('aria-expanded')).toBe('true');
  });

  it('maps keys to headers, and leaves every other key alone', () => {
    expect(headerForKey('ArrowDown', 0)).toBe(1);
    expect(headerForKey('ArrowUp', 0)).toBe(TOOLS.length - 1);
    expect(headerForKey('ArrowRight', 0)).toBeNull();
    expect(headerForKey('Enter', 2)).toBeNull();
    expect(headerForKey(' ', 2)).toBeNull();
  });
});

describe('bringing an opened pane into view', () => {
  it('leaves a pane mostly on screen be, and brings one up that opened below the fold', () => {
    expect(seenShare(100, 500, 900)).toBe(1);
    expect(seenShare(700, 1100, 900)).toBeCloseTo(0.5);
    expect(seenShare(820, 1220, 900)).toBeLessThan(SEEN);
    // A pane taller than the screen counts against the screen.
    expect(seenShare(-200, 1600, 900)).toBe(1);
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
      rerender({ active: -1 });
      expect(result.current.shown).toBe(-1);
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
  it('keep the dates the page shares', () => {
    const shared: [string, string, string][] = [
      ['PS 6', 'MA 242', '2026-10-14'],
      ['Lab 4', 'CS 112', '2026-10-16'],
      ['PS 7', 'CS 112', '2026-10-21'],
      ['Quiz 4', 'STAT 101', '2026-10-23'],
      ['PS 8', 'MA 242', '2026-10-28'],
    ];
    for (const [title, course, iso] of shared) {
      const item = CALENDAR_ITEMS.find((i) => i.title === title && i.course === course);
      expect(item, `${course} ${title}`).toBeTruthy();
      expect(item!.iso).toBe(iso);
    }
    expect(CALENDAR_ITEMS.some((i) => i.course === 'CS 112' && i.title.startsWith('HW'))).toBe(false);
    const october = CALENDAR_ITEMS.filter((i) => i.iso.startsWith('2026-10'));
    expect(new Set(october.map((i) => i.title)).size).toBe(october.length);
  });

  it('stand on the stage’s Saturday: Exam 2 three days out, a B so far', () => {
    const exam = CALENDAR_ITEMS.find((i) => i.kind === 'Exam')!;
    expect(exam.course).toBe('MA 242');
    expect(daysBetween(TODAY, exam.day)).toBe(3);
    expect(TODAY.getDay()).toBe(6);
    expect(projectGrade(GRADE_CATEGORIES, GRADE_ASSIGNMENTS)?.current.toFixed(1)).toBe('82.9');
  });
});
