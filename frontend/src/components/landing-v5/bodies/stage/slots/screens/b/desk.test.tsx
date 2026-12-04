// @vitest-environment jsdom
/**
 * App screens, variant b (the desk): its fixtures agree with the page's
 * shared dates (Exam 2 on Tuesday 20 October 2026, three days after the
 * stage's Saturday; the readiness figure following the visitor's quiz), its
 * composition holds (every sheet on the desk, no sheet over another's label
 * strip, the front one the largest, the phone's pile dealing all six), and it
 * renders as one section with one statement and six named pictures, each in
 * the tab order, a focused one lifted in place (focus over the pointer).
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dueThisWeek } from '@/components/study/hubModel';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { DESK_ASSIGNMENTS, DESK_EXAM_ISO, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_EXAMS, DESK_UPCOMING, deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_START_MASTERY, resetThreadMastery } from '@/lib/landing/thread';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.mock('./crops', () => ({ Crop: ({ id }: { id: string }) => <div data-testid={`crop-${id}`} /> }));

import { Variant } from '../B';
import { FRONT, MAX_DELAY, PILE_ORDER, WINDOWS, type DeskWindow } from './layout';
import { POS, SHEET_LIFTED, Z } from './look';

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

const DAY = 86_400_000;
const days = (iso: string) => Math.round((Date.parse(`${iso}T12:00:00`) - new Date(DESK_NOW.getFullYear(), DESK_NOW.getMonth(), DESK_NOW.getDate(), 12).getTime()) / DAY);

describe('the desk’s fixtures', () => {
  it('uses the page’s shared dates, today the stage’s Saturday, Exam 2 three days out', () => {
    expect(DESK_NOW.getDay()).toBe(6);
    expect(DESK_EXAM_ISO).toBe('2026-10-20');
    expect(days(DESK_EXAM_ISO)).toBe(3);
    expect(DESK_ASSIGNMENTS.map((a) => [a.title, a.course_id, a.due_date])).toEqual([
      ['PS 6', 'sample-ma242', '2026-10-14'],
      ['Lab 4', 'sample-cs112', '2026-10-16'],
      ['Exam 2', 'sample-ma242', '2026-10-20'],
      ['PS 7', 'sample-cs112', '2026-10-21'],
      ['Quiz 4', 'sample-stat101', '2026-10-23'],
      ['PS 8', 'sample-ma242', '2026-10-28'],
    ]);
  });

  it('selects Exam 2 in the Study hub’s exam row, with PS 8 and the final ahead', () => {
    expect(DESK_EXAMS[0]).toMatchObject({ title: 'Exam 2', iso: DESK_EXAM_ISO, type: 'Exam' });
    expect(DESK_UPCOMING.map((a) => a.title)).toEqual(['Exam 2', 'PS 8', 'Final exam']);
    const today = new Date(DESK_NOW.getFullYear(), DESK_NOW.getMonth(), DESK_NOW.getDate());
    expect(dueThisWeek(DESK_UPCOMING, today)).toBe(1);
  });

  it('reads readiness for Exam 2 off where Grow left Eigenvalues', () => {
    const recorded = deskReadiness(THREAD_START_MASTERY);
    const eig = recorded.concepts.find((c) => c.name === 'Eigenvalues')!;
    expect(recorded.label).toBe('Ready for Exam 2');
    expect(eig.m).toBe(Math.round(RECORDED_RUN.after * 100));
    expect(recorded.ready.trend).toBeGreaterThan(0);
    const own = deskReadiness(0.9);
    expect(own.concepts.find((c) => c.name === 'Eigenvalues')!.st).toBe('mastered');
    expect(own.ready.pct).toBeGreaterThan(recorded.ready.pct);
  });
});

/** A sheet's label (its icon and name, the first 160 px of its 36 px strip),
 *  in the desk's fractions (of the 1120 x 620 design). */
const strip = (w: DeskWindow) => ({ x: w.rect.x, y: w.rect.y, w: 160 / 1120, h: 36 / 620 });
const meets = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('the desk’s composition', () => {
  it('lays every sheet on the desk and never over another’s label', () => {
    for (const w of WINDOWS) {
      expect(w.rect.x).toBeGreaterThanOrEqual(0);
      expect(w.rect.y).toBeGreaterThanOrEqual(0);
      expect(w.rect.x + w.rect.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(w.rect.y + w.rect.h).toBeLessThanOrEqual(1 + 1e-9);
      expect(w.delay).toBeLessThanOrEqual(MAX_DELAY);
      expect(Math.abs(w.rest)).toBeLessThanOrEqual(1);
      for (const over of WINDOWS) if (over.z > w.z) expect(meets(over.rect, strip(w)), `${over.id} over ${w.id}’s label`).toBe(false);
    }
    expect(new Set(WINDOWS.map((w) => w.z)).size).toBe(WINDOWS.length);
  });

  it('puts the largest sheet in front, square, and deals the pile from the top', () => {
    const area = (w: DeskWindow) => w.rect.w * w.rect.h;
    const front = WINDOWS.find((w) => w.id === FRONT)!;
    expect(Math.max(...WINDOWS.map(area))).toBe(area(front));
    expect(front.rest).toBe(0);
    const byZ = [...WINDOWS].sort((a, b) => b.z - a.z).map((w) => w.delay);
    expect(byZ).toEqual([...byZ].sort((a, b) => a - b));
    expect([...PILE_ORDER].sort()).toEqual(WINDOWS.map((w) => w.id).sort());
    expect(PILE_ORDER[0]).toBe(FRONT);
  });

  it('turns only the sheets under the front one', () => {
    const front = WINDOWS.find((w) => w.id === FRONT)!;
    for (const w of WINDOWS) if (w.rest !== 0) expect(w.z, w.id).toBeLessThan(front.z);
  });

  it('places each sheet by literal classes that match its rectangle and pile order', () => {
    const pct = (cls: string, key: string) => Number(new RegExp(`(?:^|\\s)${key}-\\[([\\d.]+)%\\]`).exec(cls)![1]) / 100;
    for (const w of WINDOWS) {
      const cls = POS[w.id];
      expect(pct(cls, 'left'), `${w.id} left`).toBeCloseTo(w.rect.x, 4);
      expect(pct(cls, 'top'), `${w.id} top`).toBeCloseTo(w.rect.y, 4);
      expect(pct(cls, 'w'), `${w.id} width`).toBeCloseTo(w.rect.w, 4);
      expect(pct(cls, 'h'), `${w.id} height`).toBeCloseTo(w.rect.h, 4);
      expect(Z[w.id]).toBe(`z-${w.z}`);
    }
  });
});

describe('the desk, rendered', () => {
  it('is one section with one statement and six named pictures, a focused one lifted in place', () => {
    render(<Variant onBeta={() => {}} />);
    const section = document.getElementById('app-pages')!;
    expect(section.getAttribute('aria-labelledby')).toBe('app-pages-title');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Everything a course needs.');
    expect(screen.getByText('More of the app')).toBeTruthy();
    const desk = screen.getAllByRole('list', { name: 'Six pages of the app' })[0];
    const windows = [...desk.querySelectorAll('[role="img"]')];
    expect(windows.map((w) => w.getAttribute('aria-label'))).toEqual(WINDOWS.map((w) => w.label));
    for (const w of windows) {
      expect(w.getAttribute('tabindex')).toBe('0');
      const summary = document.getElementById(w.getAttribute('aria-describedby')!);
      expect(summary?.textContent?.length).toBeGreaterThan(20);
    }
    const lift = SHEET_LIFTED.split(' ')[0];
    const lifted = () => windows.filter((w) => w.classList.contains(lift)).map((w) => w.getAttribute('aria-label'));
    const order = () => windows.map((w) => (w.closest('li') as HTMLElement).className);
    const before = order();
    fireEvent.pointerEnter(windows[1]);
    expect(lifted()).toEqual([WINDOWS[1].label]);
    fireEvent.focus(windows[0]);
    expect(lifted()).toEqual([WINDOWS[0].label]);
    expect(order()).toEqual(before);
    fireEvent.blur(windows[0]);
    expect(lifted()).toEqual([WINDOWS[1].label]);
    fireEvent.pointerLeave(windows[1]);
    expect(lifted()).toEqual([]);
  });
});
