// @vitest-environment jsdom
/**
 * Variant C's moving parts: the active line follows the block that holds
 * the window's middle (also after a jump), each stacked crop is named by
 * its line, and the flashcard crop is a card you can turn (click, Space,
 * Enter), turns once by itself unless turned first, and starts on its
 * answer under reduced motion.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', async () => (await import('@/test-utils/mockNextDynamic')).mockNextDynamicModule());

import { DECK, DECK_AT } from '@/lib/landing/slots/more-c/study';
import { Variant } from '../C';
import { CardCrop } from './cardCrop';
import { LINES } from './lines';

afterEach(cleanup);

describe('the active line', () => {
  const RealIO = globalThis.IntersectionObserver;
  const realRect = Element.prototype.getBoundingClientRect;
  let fire: (() => void)[] = [];
  /** Each block's top, in window coordinates. */
  let tops: number[] = [];

  beforeEach(() => {
    fire = [];
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        fire.push(() => cb([], this as unknown as IntersectionObserver));
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
    } as unknown as typeof IntersectionObserver;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const i = Array.from(this.parentElement?.children ?? []).indexOf(this);
      const top = this.tagName === 'LI' ? tops[i] : 0;
      return { top, bottom: top + 300, left: 0, right: 0, width: 0, height: 300, x: 0, y: top, toJSON() {} } as DOMRect;
    };
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  });

  afterEach(() => {
    globalThis.IntersectionObserver = RealIO;
    Element.prototype.getBoundingClientRect = realRect;
  });

  const scrollTo = (next: number[]) => {
    tops = next;
    act(() => fire.forEach((f) => f()));
  };
  const activeIndex = () => screen.getAllByRole('listitem').findIndex((li) => li.hasAttribute('data-active'));

  it('is the last block whose top is at or above the window’s middle, the first before any is', () => {
    render(<Variant onBeta={() => {}} />);
    expect(activeIndex()).toBe(0);
    scrollTo([600, 900, 1200, 1500]);
    expect(activeIndex()).toBe(0);
    scrollTo([-200, 100, 400, 700]);
    expect(activeIndex()).toBe(2);
    // A jump to the end, then back to the top: decided from the positions.
    scrollTo([-2000, -1700, -1400, -1100]);
    expect(activeIndex()).toBe(3);
    scrollTo([800, 1100, 1400, 1700]);
    expect(activeIndex()).toBe(0);
  });

  it('names each stacked crop by its line', () => {
    render(<Variant onBeta={() => {}} />);
    const groups = screen.getAllByRole('group').filter((g) => g.hasAttribute('aria-labelledby'));
    expect(groups).toHaveLength(LINES.length);
    groups.forEach((g, i) => {
      const line = document.getElementById(g.getAttribute('aria-labelledby')!)!;
      expect(line.textContent).toBe(`${LINES[i].question}${LINES[i].answer}`);
    });
  });
});

describe('the flashcard crop', () => {
  const card = () => screen.getByTestId('more-c-card');
  const side = () => (card().getAttribute('aria-label')!.startsWith('Answer') ? 'answer' : 'question');

  it('turns on a click, Space and Enter, as its hint says', () => {
    render(<CardCrop turn={false} reduced={false} />);
    expect(card().tabIndex).toBe(0);
    expect(card().getAttribute('role')).toBe('button');
    expect(side()).toBe('question');
    expect(card().getAttribute('aria-label')).toContain(DECK[DECK_AT].front);
    fireEvent.click(card());
    expect(side()).toBe('answer');
    fireEvent.keyDown(card(), { key: ' ' });
    expect(side()).toBe('question');
    fireEvent.keyDown(card(), { key: 'Enter' });
    expect(side()).toBe('answer');
    fireEvent.keyDown(card(), { key: 'a' });
    expect(side()).toBe('answer');
  });

  it('turns once by itself when shown, unless turned first', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<CardCrop turn={false} reduced={false} />);
      rerender(<CardCrop turn reduced={false} />);
      act(() => vi.advanceTimersByTime(1800));
      expect(side()).toBe('answer');
      cleanup();
      render(<CardCrop turn reduced={false} />);
      fireEvent.click(card());
      fireEvent.click(card());
      act(() => vi.advanceTimersByTime(5000));
      expect(side()).toBe('question');
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts on its answer under reduced motion', () => {
    render(<CardCrop turn={false} reduced />);
    expect(side()).toBe('answer');
  });
});
