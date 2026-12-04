// @vitest-environment jsdom
/**
 * The app tour (screens, variant a): its pages are the app's own nav rows in
 * the nav's order; every crop covers the pane it is drawn in at the largest
 * pane (so no edge of a shot ever shows); the tour plays once through and
 * hands over to the visitor for good; the picker is a tab list whose tabs
 * show their page and its caption.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NAV_SECTIONS } from '@/lib/navFeatures';
import { SHOT_H, SHOT_W, TOUR_PAGES, TOUR_SECTIONS, type Crop } from '@/lib/landing/slots/screens-a/pages';
import { TourWindow } from './TourWindow';
import { useTour } from './useTour';

afterEach(cleanup);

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

  // The largest panes: wide, 1240 - 200 - 8 by 680 - 16; a phone, 430 by 600.
  const covers = (c: Crop, w: number, h: number) => (SHOT_W - c.x) * c.scale >= w && (SHOT_H - c.y) * c.scale >= h;

  it('crop every shot so it covers the pane, keeping 13 px app text at 9 px or more', () => {
    for (const page of TOUR_PAGES) {
      if (page.view.kind !== 'shot') continue;
      expect(covers(page.view.wide, 1032, 664), page.href).toBe(true);
      expect(covers(page.view.phone, 430, 600), page.href).toBe(true);
      expect(Math.min(page.view.wide.scale, page.view.phone.scale) * 13).toBeGreaterThanOrEqual(9);
    }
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
    expect(screen.getByText('Everything you upload, summarised.')).toBeTruthy();
  });

  it('moves between tabs with the arrow keys, focus following the selection', async () => {
    render(<TourWindow />);
    // The chips stand above the frame; the rail mounts with the frame.
    await waitFor(() => expect(screen.getAllByRole('tablist')).toHaveLength(2));
    const lists = screen.getAllByRole('tablist');
    const rail = within(lists.find((l) => l.getAttribute('aria-orientation') === 'vertical')!);
    const chips = within(lists.find((l) => l.getAttribute('aria-orientation') === 'horizontal')!);
    const dashboard = rail.getByRole('tab', { name: 'Dashboard' });
    dashboard.focus();
    fireEvent.keyDown(dashboard, { key: 'ArrowDown' });
    const tutor = rail.getByRole('tab', { name: 'Tutor' });
    expect(tutor.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tutor);
    fireEvent.keyDown(tutor, { key: 'End' });
    expect(rail.getByRole('tab', { name: 'Notetaker' }).getAttribute('aria-selected')).toBe('true');
    // The chips are the same tabs, the other way round.
    const notetaker = chips.getByRole('tab', { name: 'Notetaker' });
    expect(notetaker.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(notetaker, { key: 'ArrowRight' });
    expect(chips.getByRole('tab', { name: 'Dashboard' }).getAttribute('aria-selected')).toBe('true');
  });
});
