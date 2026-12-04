// @vitest-environment jsdom
/**
 * The app tour (screens, variant a): its pages are the app's own nav rows in
 * the nav's order, each a live page (never a gallery screenshot), opening on
 * the calendar; no caption claims a review schedule; the tour plays once
 * round and
 * hands over to the visitor for good; the picker is a tab list whose tabs
 * show their page and its caption.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NAV_SECTIONS } from '@/lib/navFeatures';
import { START_INDEX, TOUR_PAGES, TOUR_SECTIONS } from '@/lib/landing/slots/screens-a/pages';
import { LOADERS } from './livePages';
import { StudyHubPage } from './StudyHubPage';
import { TourWindow } from './TourWindow';
import { useTour } from './useTour';

afterEach(cleanup);
// The window fetches pages ahead of showing them: let every page's chunk
// finish loading before the test environment goes.
afterAll(() => Promise.all(Object.values(LOADERS).map((load) => load())).then(() => undefined));

const NAV_ORDER = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));

describe('tour pages', () => {
  it('are six to eight of the app’s nav rows, in the nav’s order, with its labels and icons', () => {
    expect(TOUR_PAGES.length).toBeGreaterThanOrEqual(6);
    expect(TOUR_PAGES.length).toBeLessThanOrEqual(8);
    const hrefs = TOUR_PAGES.map((p) => p.href);
    expect(hrefs).toEqual(NAV_ORDER.filter((h) => hrefs.includes(h)));
    for (const page of TOUR_PAGES) {
      const row = NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.href === page.href)!;
      expect([page.label, page.icon]).toEqual([row.label, row.icon]);
    }
    expect(TOUR_SECTIONS.flatMap((s) => s.items).map((i) => i.href)).toEqual(hrefs);
  });

  it('are each a live page, open on the calendar, and promise no review schedule', () => {
    for (const page of TOUR_PAGES) {
      expect(LOADERS[page.kind], page.href).toBeTypeOf('function');
      expect(`${page.lead} ${page.rest} ${page.alt}`, page.href).not.toMatch(/gallery|\.png|\bdue\b|before you forget|come back/i);
    }
    expect(TOUR_PAGES[START_INDEX].kind).toBe('calendar');
    expect(TOUR_PAGES.map((p) => p.href)).not.toContain('/social');
  });

  it('show Study as the Study hub on Exam 2, Eigenvalues up next, with no control that adds an exam', () => {
    expect(TOUR_PAGES.find((p) => p.href === '/study')?.kind).toBe('study');
    const { container } = render(<StudyHubPage onReady={() => {}} />);
    expect(container.textContent).toContain('Ready for Exam 2');
    expect(within(container.querySelector<HTMLElement>('[data-testid="focus-card"]')!).getByText('Eigenvalues')).toBeTruthy();
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Exam 2');
  });
});

describe('useTour', () => {
  it('plays once through, back to the first page, then rests', () => {
    const { result } = renderHook(() => useTour(3, true));
    expect([result.current.index, result.current.playing]).toEqual([0, true]);
    act(() => result.current.next());
    act(() => result.current.next());
    expect([result.current.index, result.current.playing]).toEqual([2, true]);
    act(() => result.current.next());
    expect([result.current.index, result.current.playing]).toEqual([0, false]);
    act(() => result.current.next());
    expect(result.current.index).toBe(0);
  });

  it('hands over for good when the visitor picks, and Play starts a new pass from there', () => {
    const { result } = renderHook(() => useTour(3, true));
    act(() => result.current.pick(2));
    expect([result.current.index, result.current.playing]).toEqual([2, false]);
    act(() => result.current.next());
    expect(result.current.index).toBe(2);
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    act(() => result.current.next());
    expect(result.current.index).toBe(0);
  });

  it('opens on its start page and comes back round to it', () => {
    const { result } = renderHook(() => useTour(3, true, 1));
    expect(result.current.index).toBe(1);
    act(() => result.current.next());
    act(() => result.current.next());
    act(() => result.current.next());
    expect([result.current.index, result.current.playing]).toEqual([1, false]);
  });

  it('never plays without autoplay (reduced motion)', () => {
    const { result } = renderHook(() => useTour(3, false));
    expect(result.current.playing).toBe(false);
  });
});

describe('TourWindow', () => {
  it('is a tab list of the pages whose tabs show their page and caption', async () => {
    render(<TourWindow />);
    const tabs = await screen.findAllByRole('tab', { name: 'Library' });
    expect(tabs.length).toBeGreaterThan(0);
    const library = tabs[0];
    expect(library.getAttribute('aria-selected')).toBe('false');
    fireEvent.click(library);
    expect(library.getAttribute('aria-selected')).toBe('true');
    const panel = document.getElementById(library.getAttribute('aria-controls')!)!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel.getAttribute('aria-label')).toBe('Library page');
    expect(screen.getByRole('img', { name: /^The library:/ })).toBeTruthy();
    expect(screen.getByText('Everything you upload, read for you.')).toBeTruthy();
  });

  it('moves between tabs with the arrow keys, focus following the selection', async () => {
    render(<TourWindow />);
    // The chips stand above the frame; the rail mounts with the frame.
    await waitFor(() => expect(screen.getAllByRole('tablist')).toHaveLength(2));
    const lists = screen.getAllByRole('tablist');
    const rail = within(lists.find((l) => l.getAttribute('aria-orientation') === 'vertical')!);
    const chips = within(lists.find((l) => l.getAttribute('aria-orientation') === 'horizontal')!);
    // It opens on the calendar, the one tab in the tab order.
    const calendar = rail.getByRole('tab', { name: 'Calendar' });
    expect(calendar.getAttribute('tabindex')).toBe('0');
    calendar.focus();
    fireEvent.keyDown(calendar, { key: 'ArrowUp' });
    const library = rail.getByRole('tab', { name: 'Library' });
    expect(library.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(library);
    fireEvent.keyDown(library, { key: 'End' });
    expect(rail.getByRole('tab', { name: 'Grades' }).getAttribute('aria-selected')).toBe('true');
    // The chips are the same tabs, the other way round.
    const grades = chips.getByRole('tab', { name: 'Grades' });
    expect(grades.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(grades, { key: 'ArrowRight' });
    expect(chips.getByRole('tab', { name: 'Dashboard' }).getAttribute('aria-selected')).toBe('true');
  });
});
