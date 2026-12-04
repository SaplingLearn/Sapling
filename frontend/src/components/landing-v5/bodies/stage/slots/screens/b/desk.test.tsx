// @vitest-environment jsdom
/**
 * App screens, variant b (the desk): its fixtures say what the windows claim
 * (the calendar's three weeks with Exam 2 the Tuesday after "today", the
 * grade projector's numbers, the readiness figure following the visitor's
 * quiz), its composition holds (every window on the desk, one front window,
 * the phone's pile dealing all six), and it renders as one section with one
 * statement and six named pictures, each in the tab order, the front one
 * labelled, a lifted one labelled instead.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { DESK_CELLS, DESK_EXAM_ISO, DESK_TODAY } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_ASSIGNMENTS, DESK_CATEGORIES } from '@/lib/landing/slots/screens-b/grades';
import { deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_START_MASTERY, resetThreadMastery } from '@/lib/landing/thread';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.mock('./crops', () => ({ Crop: ({ id }: { id: string }) => <div data-testid={`crop-${id}`} /> }));

import { Variant } from '../B';
import { FRONT, MAX_DELAY, PILE_ORDER, WINDOWS } from './layout';

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

describe('the desk’s fixtures', () => {
  it('shows the exam’s week first, the Tuesday after the stage’s Saturday', () => {
    expect(DESK_TODAY.getDay()).toBe(6);
    expect(DESK_CELLS).toHaveLength(21);
    expect(DESK_CELLS[0].day.getDay()).toBe(1);
    expect(DESK_CELLS.every((c) => !c.past && !c.today)).toBe(true);
    const exam = DESK_CELLS.find((c) => c.iso === DESK_EXAM_ISO);
    expect(DESK_CELLS.indexOf(exam!)).toBe(1);
    expect(exam?.day.getDay()).toBe(2);
    expect(exam?.items.map((i) => [i.title, i.kind, i.course])).toEqual([['Exam 2', 'Exam', 'MA 242']]);
  });

  it('projects MA 242’s grade by the gradebook’s own rule', () => {
    const p = projectGrade(DESK_CATEGORIES, DESK_ASSIGNMENTS);
    expect(p).not.toBeNull();
    expect(p!.current).toBeCloseTo(85.075, 2);
    expect(p!.floor).toBeLessThan(p!.current);
    expect(p!.ceiling).toBeGreaterThan(87);
  });

  it('reads readiness for Exam 2 off where Grow left Eigenvalues', () => {
    const recorded = deskReadiness(THREAD_START_MASTERY);
    const eig = recorded.concepts.find((c) => c.name === 'Eigenvalues')!;
    expect(eig.m).toBe(Math.round(RECORDED_RUN.after * 100));
    expect(recorded.ready.trend).toBeGreaterThan(0);
    const own = deskReadiness(0.9);
    expect(own.concepts.find((c) => c.name === 'Eigenvalues')!.st).toBe('mastered');
    expect(own.ready.pct).toBeGreaterThan(recorded.ready.pct);
  });
});

describe('the desk’s composition', () => {
  it('lays every window on the desk, one in front, and the pile deals all of them', () => {
    for (const w of WINDOWS) {
      expect(w.rect.x).toBeGreaterThanOrEqual(0);
      expect(w.rect.y).toBeGreaterThanOrEqual(0);
      expect(w.rect.x + w.rect.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(w.rect.y + w.rect.h).toBeLessThanOrEqual(1 + 1e-9);
      expect(w.delay).toBeLessThanOrEqual(MAX_DELAY);
      const words = w.label.split(' ').length;
      expect(words).toBeGreaterThanOrEqual(2);
      expect(words).toBeLessThanOrEqual(4);
    }
    expect(new Set(WINDOWS.map((w) => w.z)).size).toBe(WINDOWS.length);
    const top = Math.max(...WINDOWS.map((w) => w.z));
    expect(WINDOWS.find((w) => w.z === top)?.id).toBe(FRONT);
    expect([...PILE_ORDER].sort()).toEqual(WINDOWS.map((w) => w.id).sort());
    expect(PILE_ORDER[0]).toBe(FRONT);
  });
});

describe('the desk, rendered', () => {
  it('is one section with one statement and six named pictures, the front one labelled', () => {
    render(<Variant onBeta={() => {}} />);
    const section = document.getElementById('app-pages')!;
    expect(section.getAttribute('aria-labelledby')).toBe('app-pages-title');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('The same exam, on every page.');
    const desk = screen.getAllByRole('list', { name: 'Six pages of the app' })[0];
    const windows = [...desk.querySelectorAll('[role="img"]')];
    expect(windows.map((w) => w.getAttribute('aria-label'))).toEqual(WINDOWS.map((w) => w.label));
    for (const w of windows) {
      expect(w.getAttribute('tabindex')).toBe('0');
      const summary = document.getElementById(w.getAttribute('aria-describedby')!);
      expect(summary?.textContent?.length).toBeGreaterThan(20);
    }
    const shown = () => [...desk.querySelectorAll('[aria-hidden="true"].rounded-full')].filter((l) => l.className.includes('opacity-100')).map((l) => l.textContent);
    expect(shown()).toEqual([WINDOWS.find((w) => w.id === FRONT)!.label]);
    fireEvent.focus(windows[0]);
    expect(shown()).toEqual([WINDOWS[0].label]);
    fireEvent.blur(windows[0]);
    expect(shown()).toEqual([WINDOWS.find((w) => w.id === FRONT)!.label]);
  });
});
