// @vitest-environment jsdom
/**
 * App screens, variant b (the desk): its fixtures agree with the page's
 * shared dates (Exam 2 on Tuesday 20 October 2026, three days after the
 * stage's Saturday; the readiness figure following the visitor's quiz), its
 * composition holds (every sheet on the desk, no sheet over another's label
 * strip, the calendar 1.3x any other, the back sheets turned and tucked
 * under it, the phone's pile dealing all six), and it
 * renders as one section with one statement and six named pictures, each in
 * the tab order, a keyboard-focused one raised above the desk.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dueThisWeek } from '@/components/study/hubModel';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { DESK_ASSIGNMENTS, DESK_EXAM_ISO, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_EXAMS, DESK_UPCOMING, deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_START_MASTERY, resetThreadMastery } from '@/lib/landing/thread';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.mock('./crops', () => ({ Crop: ({ id }: { id: string }) => <div data-testid={`crop-${id}`} /> }));

import { Variant } from '../B';
import { DESK_H, DESK_W, FRONT, MAX_DELAY, PILE_ORDER, WINDOWS, type DeskWindow } from './layout';
import { PILE_BODY, POS, RAISED, ROT, Z } from './look';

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

/** A sheet's label: its icon and name, the first 160 px of its 36 px strip. */
const strip = (w: DeskWindow) => ({ x: w.rect.x, y: w.rect.y, w: 160, h: 36 });
const meets = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const area = (w: DeskWindow) => w.rect.w * w.rect.h;

describe('the desk’s composition', () => {
  it('lays every sheet on the desk and never over another’s label', () => {
    for (const w of WINDOWS) {
      expect(w.rect.x).toBeGreaterThanOrEqual(0);
      expect(w.rect.y).toBeGreaterThanOrEqual(0);
      expect(w.rect.x + w.rect.w).toBeLessThanOrEqual(DESK_W);
      expect(w.rect.y + w.rect.h).toBeLessThanOrEqual(DESK_H);
      for (const over of WINDOWS) if (over.z > w.z) expect(meets(over.rect, strip(w)), `${over.id} over ${w.id}’s label`).toBe(false);
    }
    expect(new Set(WINDOWS.map((w) => w.z)).size).toBe(WINDOWS.length);
  });

  it('makes the calendar clearly the largest, square, and deals the pile from the top, 100 ms apart', () => {
    const front = WINDOWS.find((w) => w.id === FRONT)!;
    for (const w of WINDOWS) if (w !== front) expect(area(front) / area(w), w.id).toBeGreaterThanOrEqual(1.3);
    expect(front.rest).toBe(0);
    const byZ = [...WINDOWS].sort((a, b) => b.z - a.z).map((w) => w.delay);
    expect(byZ).toEqual(byZ.map((_, i) => i * 100));
    expect(MAX_DELAY).toBe(500);
    expect([...PILE_ORDER].sort()).toEqual(WINDOWS.map((w) => w.id).sort());
  });

  it('turns only the sheets under the front one, visibly, and tucks them deep', () => {
    const front = WINDOWS.find((w) => w.id === FRONT)!;
    for (const w of WINDOWS) {
      if (w.z < front.z) {
        expect(Math.abs(w.rest), w.id).toBeGreaterThanOrEqual(1.5);
        expect(Math.abs(w.rest), w.id).toBeLessThanOrEqual(2);
        const r = w.rect;
        const f = front.rect;
        const covered = Math.max(0, Math.min(r.x + r.w, f.x + f.w) - Math.max(r.x, f.x)) * Math.max(0, Math.min(r.y + r.h, f.y + f.h) - Math.max(r.y, f.y));
        expect(covered / area(w), `${w.id} under the calendar`).toBeGreaterThanOrEqual(0.25);
      } else expect(w.rest, w.id).toBe(0);
    }
  });

  it('deals the pile so each card covers all of the one under it but its strip, at every width', () => {
    // PILE_BODY's height under a set of breakpoints: the base, then each override in turn.
    const height = (cls: string, bps: string[]) =>
      bps.reduce((v, bp) => {
        const hit = cls.split(' ').find((c) => c.startsWith(`${bp}:h-[`));
        return hit ? Number(hit.slice(bp.length + 4, -3)) : v;
      }, Number(cls.split(' ').find((c) => c.startsWith('h-['))!.slice(3, -3)));
    for (const bps of [[], ['max-[388px]'], ['max-[388px]', 'max-[359px]'], ['sm']]) {
      const h = PILE_ORDER.map((id) => height(PILE_BODY[id], bps));
      for (let i = 1; i < h.length; i++) expect(h[i] + 44, `${PILE_ORDER[i]} over ${PILE_ORDER[i - 1]} at ${bps.join('+') || 'base'}`).toBeGreaterThanOrEqual(h[i - 1]);
    }
  });

  it('places each sheet by literal classes that match its rectangle and pile order', () => {
    const px = (cls: string, key: string) => Number(new RegExp(`(?:^|\\s)${key}-\\[(\\d+)px\\]`).exec(cls)![1]);
    for (const w of WINDOWS) {
      const cls = POS[w.id];
      expect([px(cls, 'left'), px(cls, 'top'), px(cls, 'w'), px(cls, 'h')], w.id).toEqual([w.rect.x, w.rect.y, w.rect.w, w.rect.h]);
      expect(Z[w.id]).toBe(`z-${w.z}`);
      const rot = ROT[w.id];
      expect(rot ? (rot.startsWith('-') ? -1 : 1) * Number(/\[([\d.]+)deg\]/.exec(rot)![1]) : 0, `${w.id} turn`).toBe(w.rest);
    }
  });
});

describe('the desk, rendered', () => {
  it('is one section with one statement and six named pictures, a keyboard-focused one raised', () => {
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
    // A keyboard's focus raises the sheet above the desk; a pointer does nothing.
    const li = (i: number) => windows[i].closest('li') as HTMLElement;
    const before = windows.map((_, i) => li(i).className);
    fireEvent.pointerEnter(windows[1]);
    expect(windows.map((_, i) => li(i).className)).toEqual(before);
    act(() => (windows[0] as HTMLElement).focus());
    const keyboard = windows[0].matches(':focus-visible');
    expect(li(0).classList.contains(RAISED)).toBe(keyboard);
    act(() => (windows[0] as HTMLElement).blur());
    expect(li(0).classList.contains(RAISED)).toBe(false);
  });
});
