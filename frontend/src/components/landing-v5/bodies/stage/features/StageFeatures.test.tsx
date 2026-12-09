// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEATURES } from './features';
import { StageFeatures, TURN_EVERY_MS } from './StageFeatures';

/** The deck's observer, driven by hand: `show(ratio)` says how much of the
 *  deck is on screen. */
let show: (ratio: number) => void = () => {};
function onScreen() {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private report: (entries: { isIntersecting: boolean; intersectionRatio: number; target: Element }[]) => void) {}
      // Other pieces watch themselves too (the squirrel): only the deck's is driven.
      observe(target: HTMLElement) {
        if (target.dataset.testid !== 'landing-features-stack') return;
        show = (ratio) => act(() => this.report([{ isIntersecting: ratio > 0, intersectionRatio: ratio, target }]));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const front = () => document.querySelector('[data-front]') as HTMLElement;

describe('the features section', () => {
  it('is one labelled section: a tab and a card per feature, the first in front', () => {
    render(<StageFeatures onBeta={() => {}} />);
    const section = document.getElementById('features')!;
    expect(document.getElementById(section.getAttribute('aria-labelledby')!)!.textContent).toBe('One place to study');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(FEATURES.map((f) => f.name));
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', ...FEATURES.slice(1).map(() => 'false')]);
    expect(document.querySelectorAll('[data-card]')).toHaveLength(FEATURES.length);
    expect(front().id).toBe(tabs[0].getAttribute('aria-controls'));
    expect(within(front()).getByRole('heading', { level: 3 }).textContent).toBe(FEATURES[0].title);
  });

  it('brings a tab’s card to the front and leaves the others inert', () => {
    render(<StageFeatures onBeta={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Flashcards' }));
    expect(screen.getByRole('tab', { name: 'Flashcards' }).getAttribute('aria-selected')).toBe('true');
    expect(front().dataset.testid).toBe('landing-feature-flashcards');
    const behind = [...document.querySelectorAll<HTMLElement>('[data-card]:not([data-front])')];
    expect(behind).toHaveLength(FEATURES.length - 1);
    expect(behind.every((card) => card.getAttribute('aria-hidden') === 'true' && card.firstElementChild!.hasAttribute('inert'))).toBe(true);
  });

  it('moves along the tabs with the arrow keys, round the ends', () => {
    render(<StageFeatures onBeta={() => {}} />);
    const list = screen.getByRole('tablist');
    fireEvent.keyDown(list, { key: 'ArrowLeft' });
    expect(front().dataset.testid).toBe(`landing-feature-${FEATURES[FEATURES.length - 1].id}`);
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(front().dataset.testid).toBe(`landing-feature-${FEATURES[1].id}`);
    expect(document.activeElement).toBe(screen.getAllByRole('tab')[1]);
  });

  it('brings a card behind to the front when it is clicked', () => {
    render(<StageFeatures onBeta={() => {}} />);
    fireEvent.click(screen.getByTestId('landing-feature-guide'));
    expect(front().dataset.testid).toBe('landing-feature-guide');
  });

  it('opens the sign-up from the front card, under the page’s label when it has one', () => {
    const onBeta = vi.fn();
    render(<StageFeatures onBeta={onBeta} ctaLabel="Sign up" />);
    const button = within(front()).getByRole('button', { name: 'Sign up' });
    fireEvent.click(button);
    expect(onBeta).toHaveBeenCalledTimes(1);
  });

  it('has a pause for the keyboard that says what it will do', () => {
    render(<StageFeatures onBeta={() => {}} />);
    const pause = screen.getByTestId('landing-features-pause');
    expect(pause.getAttribute('aria-label')).toBe('Pause the features');
    act(() => {
      fireEvent.click(pause);
    });
    expect(pause.getAttribute('aria-label')).toBe('Play the features');
  });

  it('lists the knowledge tree and no study rooms', () => {
    expect(FEATURES.map((f) => f.name)).toContain('Knowledge tree');
    expect(FEATURES.map((f) => f.name)).not.toContain('Study rooms');
    render(<StageFeatures onBeta={() => {}} />);
    // Its picture is a recording of the app's tree, loaded when it plays:
    // the card says what it shows.
    expect(screen.getByTestId('landing-feature-tree').textContent).toContain('See what you know');
  });
});

describe('the deck on its own', () => {
  const id = () => front().dataset.testid!.replace('landing-feature-', '');
  /** As long as the front card stays (a card may ask for longer). */
  const turn = () => act(() => void vi.advanceTimersByTime(FEATURES.find((f) => f.id === id())?.stay ?? TURN_EVERY_MS));

  it('turns to the next card every few seconds while it is on screen, round the end', () => {
    vi.useFakeTimers();
    onScreen();
    render(<StageFeatures onBeta={() => {}} />);
    turn();
    expect(id()).toBe(FEATURES[0].id); // not on screen yet
    show(1);
    turn();
    expect(id()).toBe(FEATURES[1].id);
    for (let i = 2; i <= FEATURES.length; i++) turn();
    expect(id()).toBe(FEATURES[0].id);
    show(0);
    turn();
    expect(id()).toBe(FEATURES[0].id);
  });

  it('stays longer on the study guide, whose recording has further to go', () => {
    vi.useFakeTimers();
    onScreen();
    render(<StageFeatures onBeta={() => {}} />);
    show(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Study guides' }));
    act(() => void vi.advanceTimersByTime(TURN_EVERY_MS));
    expect(id()).toBe('guide');
    act(() => void vi.advanceTimersByTime(FEATURES.find((f) => f.id === 'guide')!.stay! - TURN_EVERY_MS));
    expect(id()).toBe('notes');
  });

  it('keeps turning after a pick, from the picked card, and with the pointer on it', () => {
    vi.useFakeTimers();
    onScreen();
    render(<StageFeatures onBeta={() => {}} />);
    show(1);
    fireEvent.pointerEnter(screen.getByTestId('landing-features-stack'));
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    const notes = FEATURES.find((f) => f.id === 'notes')?.stay ?? TURN_EVERY_MS;
    act(() => void vi.advanceTimersByTime(notes - 1));
    expect(id()).toBe('notes');
    act(() => void vi.advanceTimersByTime(1));
    expect(id()).toBe('calendar');
    turn();
    expect(id()).toBe('grades');
  });

  it('waits while the keyboard is in the deck, and when it is paused', () => {
    vi.useFakeTimers();
    onScreen();
    render(<StageFeatures onBeta={() => {}} />);
    show(1);
    const tab = screen.getAllByRole('tab')[0];
    const keyboard = vi.spyOn(tab, 'matches').mockReturnValue(true);
    fireEvent.focus(tab);
    turn();
    expect(id()).toBe(FEATURES[0].id);
    fireEvent.blur(tab);
    turn();
    expect(id()).toBe(FEATURES[1].id);
    // A click's focus is not the keyboard's: the deck goes on.
    keyboard.mockReturnValue(false);
    fireEvent.focus(tab);
    turn();
    expect(id()).toBe(FEATURES[2].id);
    fireEvent.click(screen.getByTestId('landing-features-pause'));
    turn();
    expect(id()).toBe(FEATURES[2].id);
  });

  it('plays the front card’s picture, and only while enough of the deck is on screen', () => {
    vi.useFakeTimers();
    onScreen();
    render(<StageFeatures onBeta={() => {}} />);
    const playing = () => [...document.querySelectorAll<HTMLElement>('[data-play]')].map((c) => c.dataset.testid);
    expect(playing()).toEqual([]);
    show(0.2);
    expect(playing()).toEqual([]);
    show(0.6);
    expect(playing()).toEqual([`landing-feature-${FEATURES[0].id}`]);
    turn();
    expect(playing()).toEqual([`landing-feature-${FEATURES[1].id}`]);
    show(0);
    expect(playing()).toEqual([]);
  });
});
