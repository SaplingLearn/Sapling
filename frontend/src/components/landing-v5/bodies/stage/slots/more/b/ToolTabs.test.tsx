// @vitest-environment jsdom
/**
 * The tools tour (slot `more`, variant b): the tabs pattern (one tab stop,
 * the arrows and Home / End move and select, the panel labelled by its tab),
 * the frame's name, description and sentence following the tab, autoplay
 * moving on when the hairline is full and stopping for good when the visitor
 * clicks, presses a key or moves the mouse over the frame (the Pause button
 * stops and restarts it), and no autoplay at all under reduced motion. The
 * screens are stood in for (each pane is the app's own component, tested
 * where it lives); the fixtures are checked against the stage's dates.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysBetween, parseDay } from '@/components/calendar/v2/calendarModel';
import { TOUR_ASSIGNMENTS, TOUR_EXAM_2_ISO, TOUR_TODAY } from '@/lib/landing/slots/more-b/calendar';
import { TOUR_DECK, TOUR_REVIEW_START } from '@/lib/landing/slots/more-b/flashcards';
import { TOUR_GRADES, TOUR_PREDICTION } from '@/lib/landing/slots/more-b/grades';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => motion.reduced }));
// The screens are stood in for: each pane is the app's own component, tested
// where it lives. The stand-ins replace each tool's loader, so no test ever
// fetches a real pane's chunk (one arriving after a test ends would load the
// app's reader into a torn-down environment).
vi.mock('./tools', async (original) => {
  const { TOOLS } = await original<typeof import('./tools')>();
  return {
    TOOLS: TOOLS.map((t) => {
      const Pane = () => <div data-testid={`pane-${t.key}`} />;
      return { ...t, load: () => Promise.resolve(Pane), ready: () => Pane };
    }),
  };
});

import { zoomFor } from './panes/useReviewZoom';
import { TOOLS } from './tools';
import { ToolTabs } from './ToolTabs';

/** The hairline's animations, so a test can finish one. */
let fills: { onfinish: (() => void) | null; play: () => void; pause: () => void; cancel: () => void }[] = [];

beforeEach(() => {
  fills = [];
  HTMLElement.prototype.animate = vi.fn(() => {
    const a = { onfinish: null, play: vi.fn(), pause: vi.fn(), cancel: vi.fn() };
    fills.push(a);
    return a as unknown as Animation;
  });
});

afterEach(() => {
  cleanup();
  motion.reduced = false;
  // @ts-expect-error jsdom has no animate: put it back as it was.
  delete HTMLElement.prototype.animate;
});

const tabs = () => screen.getAllByRole('tab');
const selected = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true');
/** A tab's name (its full name; a phone shows the short one beside it). */
const nameOf = (t: HTMLElement | undefined) => t?.querySelector('[data-name]')?.textContent;
/** A finger's stroke across the frame. */
const stroke = (el: Element, dx: number, dy = 0) => {
  const at = (type: string, x: number, y: number) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperties(e, { pointerType: { value: 'touch' }, pointerId: { value: 1 } });
    fireEvent(el, e);
  };
  at('pointerdown', 200, 300);
  at('pointerup', 200 + dx, 300 + dy);
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe('the tools tour', () => {
  it('is a tablist of the tools, one tab stop, its panel labelled by the selected tab', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    expect(tabs().map(nameOf)).toEqual(TOOLS.map((t) => t.name));
    expect(tabs().map((t) => t.getAttribute('aria-label') ?? t.textContent)).toEqual(TOOLS.map((t) => t.name));
    expect(tabs().filter((t) => t.tabIndex === 0)).toHaveLength(1);
    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(selected()!.id);
    expect(screen.getByRole('img', { name: TOOLS[0].frame })).toBeTruthy();
    expect(screen.getByText(TOOLS[0].line)).toBeTruthy();
  });

  it('moves with the arrows, Home and End, and the frame, its description and sentence follow', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    fireEvent.keyDown(tabs()[0], { key: 'ArrowRight' });
    expect(nameOf(selected())).toBe(TOOLS[1].name);
    expect(document.activeElement).toBe(selected());
    const frame = screen.getByRole('img', { name: TOOLS[1].frame });
    expect(document.getElementById(frame.getAttribute('aria-describedby')!)!.textContent).toBe(TOOLS[1].summary);
    expect(screen.getByText(TOOLS[1].line)).toBeTruthy();
    fireEvent.keyDown(selected()!, { key: 'End' });
    expect(nameOf(selected())).toBe(TOOLS[TOOLS.length - 1].name);
    fireEvent.keyDown(selected()!, { key: 'ArrowRight' });
    expect(nameOf(selected())).toBe(TOOLS[0].name);
    fireEvent.keyDown(selected()!, { key: 'ArrowLeft' });
    fireEvent.keyDown(selected()!, { key: 'Home' });
    expect(nameOf(selected())).toBe(TOOLS[0].name);
    expect(await screen.findByTestId('pane-calendar')).toBeTruthy();
  });

  it('moves on when the hairline is full, and a click stops it for good', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    expect(screen.getByRole('button', { name: 'Pause autoplay' })).toBeTruthy();
    act(() => fills.at(-1)!.onfinish!());
    expect(nameOf(selected())).toBe(TOOLS[1].name);
    fireEvent.click(tabs()[2]);
    expect(nameOf(selected())).toBe(TOOLS[2].name);
    expect(screen.getByRole('button', { name: 'Play autoplay' })).toBeTruthy();
    const made = fills.length;
    await settle();
    expect(fills.length).toBe(made);
  });

  it('stops when the mouse moves over the frame; Play starts it again, Pause stops it', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    await screen.findByTestId('pane-calendar');
    // A press inside the picture is the page's own (a pane replaying its
    // controls): it never takes over.
    fireEvent.click(screen.getByTestId('pane-calendar'));
    expect(screen.getByRole('button', { name: 'Pause autoplay' })).toBeTruthy();
    const frame = screen.getByTestId('landing-tools-frame');
    const move = new MouseEvent('pointermove', { bubbles: true });
    Object.defineProperties(move, { pointerType: { value: 'mouse' }, movementX: { value: 3 }, movementY: { value: 0 } });
    fireEvent(frame, move);
    expect(screen.getByRole('button', { name: 'Play autoplay' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play autoplay' }));
    expect(screen.getByRole('button', { name: 'Pause autoplay' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pause autoplay' }));
    expect(screen.getByRole('button', { name: 'Play autoplay' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play autoplay' }));
    expect(screen.getByRole('button', { name: 'Pause autoplay' })).toBeTruthy();
  });

  it('goes round once: after the last tool it rests on the first', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    for (let i = 0; i < TOOLS.length; i++) act(() => fills.at(-1)!.onfinish!());
    expect(nameOf(selected())).toBe(TOOLS[0].name);
    expect(screen.getByRole('button', { name: 'Play autoplay' })).toBeTruthy();
  });

  it('moves with a sideways swipe on the frame, not a scroll, and the swipe stops autoplay', async () => {
    render(<ToolTabs id="t" />);
    await settle();
    const frame = screen.getByTestId('landing-tools-frame');
    stroke(frame, -20, 220);
    expect(nameOf(selected())).toBe(TOOLS[0].name);
    expect(screen.getByRole('button', { name: 'Pause autoplay' })).toBeTruthy();
    stroke(frame, -90, 10);
    expect(nameOf(selected())).toBe(TOOLS[1].name);
    expect(screen.getByRole('button', { name: 'Play autoplay' })).toBeTruthy();
    stroke(frame, 90);
    stroke(frame, 90);
    expect(nameOf(selected())).toBe(TOOLS[TOOLS.length - 1].name);
  });

  it('never moves on its own under reduced motion, and has no Pause button', async () => {
    motion.reduced = true;
    render(<ToolTabs id="t" />);
    await settle();
    expect(screen.queryByRole('button', { name: /autoplay/ })).toBeNull();
    expect(fills).toHaveLength(0);
  });
});

describe('the tour’s sample data', () => {
  it('is the stage’s Saturday: Exam 2 three days away, on the calendar and in the grade book', () => {
    expect(daysBetween(TOUR_TODAY, parseDay(TOUR_EXAM_2_ISO))).toBe(3);
    expect(TOUR_ASSIGNMENTS.find((a) => a.id === 'exam2')?.due_date).toBe(TOUR_EXAM_2_ISO);
    expect(TOUR_GRADES.assignments.find((a) => a.id === 'exam2')?.points_earned).toBeNull();
  });

  it('opens the review partway, on a card that exists, with only earlier cards rated', () => {
    const ids = TOUR_DECK.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TOUR_REVIEW_START.idx).toBeLessThan(ids.length);
    for (const id of Object.keys(TOUR_REVIEW_START.ratings)) expect(ids.indexOf(id)).toBeLessThan(TOUR_REVIEW_START.idx);
  });

  it('works its grades out by the app’s rule, and 44 of 50 on Exam 2 raises the grade', () => {
    expect(TOUR_GRADES.percent).not.toBeNull();
    expect(TOUR_GRADES.letter).toBe('B');
    expect(TOUR_PREDICTION.percent!).toBeGreaterThan(TOUR_GRADES.percent!);
  });
});

describe('the flashcard review’s size in the frame', () => {
  it('is its own on a phone or a narrow frame, larger on a wide one, as far as the height allows', () => {
    expect(zoomFor(390, 600)).toBe(1);
    expect(zoomFor(880, 600)).toBe(1);
    expect(zoomFor(1120, 594)).toBeGreaterThan(1);
    expect(zoomFor(1120, 594) * 490).toBeLessThanOrEqual(594 - 32);
    expect(zoomFor(2400, 2000)).toBe(1.3);
  });
});
