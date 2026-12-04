// @vitest-environment jsdom
/**
 * The semester timeline rendered: one label and one statement; wide, the
 * five stops a real tablist (one Tab stop, the arrow keys, Home and End
 * moving the pick and the focus, the panel labelled by the picked stop and
 * its frame named for it); narrow, the same stops as disclosures, one open
 * at a time, the open one closing on a second press. The graph's renderer
 * is stood in for: its own tests cover it.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.mock('@/components/graph/KnowledgeGraph', () => ({ KnowledgeGraph: () => <div data-testid="graph-stub" /> }));

import { STOPS } from '@/lib/landing/slots/start-a/stops';
import { Variant } from '../A';
import { LAST_WEEK, setMapWeek } from './mapWeek';

afterEach(cleanup);

const wide = () => screen.getByRole('tablist');
const narrow = () => document.querySelector('ol')!;

describe('the semester timeline', () => {
  it('says one label and one statement', () => {
    render(<Variant onBeta={() => {}} />);
    const section = document.getElementById('term')!;
    expect(section.getAttribute('aria-labelledby')).toBe('term-title');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('From the syllabus to the final.');
    expect(within(section).getByText('Across the semester')).toBeTruthy();
  });

  it('is a tablist of the five stops, the first picked, one Tab stop', () => {
    render(<Variant onBeta={() => {}} />);
    const tabs = within(wide()).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(STOPS.map((s) => `${s.week}${s.name}`));
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id);
    expect(tabs[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(within(panel).getByText(STOPS[0].line)).toBeTruthy();
    expect(within(panel).getByRole('img', { name: 'Calendar' })).toBeTruthy();
  });

  it('moves the pick and the focus with the arrow keys, Home and End, wrapping', () => {
    render(<Variant onBeta={() => {}} />);
    const tabs = within(wide()).getAllByRole('tab');
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);
    expect(within(screen.getByRole('tabpanel')).getByRole('img', { name: 'Knowledge graph' })).toBeTruthy();
    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(document.activeElement).toBe(tabs[4]);
    expect(within(screen.getByRole('tabpanel')).getByText(STOPS[4].line)).toBeTruthy();
    fireEvent.keyDown(tabs[4], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[0]);
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(tabs[4].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[4], { key: 'Home' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  });

  it('picks a stop on a click, and the frame says what it shows', async () => {
    render(<Variant onBeta={() => {}} />);
    const tabs = within(wide()).getAllByRole('tab');
    await act(async () => {
      fireEvent.click(tabs[2]);
    });
    const frame = within(screen.getByRole('tabpanel')).getByRole('img', { name: 'Study hub' });
    const said = document.getElementById(frame.getAttribute('aria-describedby')!)!.textContent;
    expect(said).toContain('readiness for it at 42 percent');
  });

  it('moves on with “Next”, the focus staying on it, and hands the focus to finals at the end', async () => {
    render(<Variant onBeta={() => {}} />);
    const tabs = within(wide()).getAllByRole('tab');
    const next = () => within(screen.getByRole('tabpanel')).queryByRole('button', { name: /^Next: / });
    expect(next()!.textContent).toBe(`Next: ${STOPS[1].name} →`);
    for (let i = 1; i < STOPS.length; i++) {
      const button = next()!;
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(tabs[i].getAttribute('aria-selected')).toBe('true');
      if (i < STOPS.length - 1) expect(document.activeElement).toBe(next());
    }
    expect(next()).toBeNull();
    expect(document.activeElement).toBe(tabs[STOPS.length - 1]);
    expect(screen.getByRole('tabpanel').tabIndex).toBe(0);
  });

  it('writes beside the map the day of the week it pictures', async () => {
    render(<Variant onBeta={() => {}} />);
    const tabs = within(wide()).getAllByRole('tab');
    await act(async () => {
      fireEvent.click(tabs[1]);
    });
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Fri, Sep 25')).toBeTruthy();
    act(() => setMapWeek(0));
    expect(within(panel).getByText('Fri, Sep 11')).toBeTruthy();
    act(() => setMapWeek(LAST_WEEK));
  });

  it('narrow: the stops are disclosures, one open at a time, the open one closing on a second press', () => {
    render(<Variant onBeta={() => {}} />);
    const buttons = within(narrow()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false', 'false', 'false']);
    fireEvent.click(buttons[3]);
    expect(buttons.map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false', 'true', 'false']);
    const region = document.getElementById(buttons[3].getAttribute('aria-controls')!)!;
    expect(region.hidden).toBe(false);
    expect(within(region).getByText(STOPS[3].line)).toBeTruthy();
    fireEvent.click(buttons[3]);
    expect(buttons[3].getAttribute('aria-expanded')).toBe('false');
    expect(region.hidden).toBe(true);
  });
});
