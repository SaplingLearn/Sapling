// @vitest-environment jsdom
/**
 * The landing on a phone: one section of five step cards, swiped sideways
 * with no pinning, the first of them the semester's map (a button per
 * class). Lines over the cards (no chips, no arrows) move the deck; the one
 * question checks and feeds Grow and Branch.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_QUESTIONS } from '@/lib/landing/quizModel';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));

import { PHONE_COURSES, weakestOf } from './phoneCourses';
import { PhoneSteps } from './PhoneSteps';
import { afterAnswer } from './StepCards';
import { cardAt } from './useSwipeDeck';
import { PHONE_QUERY } from '../usePinnedLoop';
import { HERO_PHONE, HeroSection } from '../../../hero/parts';

const scrollTo = vi.fn();

beforeEach(() => {
  scrollTo.mockClear();
  Element.prototype.scrollTo = scrollTo as unknown as typeof Element.prototype.scrollTo;
});
afterEach(cleanup);

describe('cardAt', () => {
  it('rounds to the nearest card, and the end of the row is the last card', () => {
    expect(cardAt(0, 1000, 300, 5)).toBe(0);
    expect(cardAt(140, 1000, 300, 5)).toBe(0);
    expect(cardAt(160, 1000, 300, 5)).toBe(1);
    expect(cardAt(910, 1000, 300, 5)).toBe(3);
    expect(cardAt(999, 1000, 300, 5)).toBe(4);
    expect(cardAt(5000, 9000, 300, 5)).toBe(4);
    expect(cardAt(0, 0, 0, 0)).toBe(0);
  });
});

describe('the phone semester', () => {
  it('places every concept of every sample course, and its tier counts add up', () => {
    const concepts = SAMPLE_GRAPH.nodes.filter((n) => !n.is_subject_root);
    expect(PHONE_COURSES.flatMap((c) => c.concepts)).toHaveLength(concepts.length);
    for (const course of PHONE_COURSES) {
      const total = Object.values(course.counts).reduce((a, b) => a + b, 0);
      expect(total).toBe(course.concepts.length);
      expect(course.links.length).toBeGreaterThan(0);
    }
    expect(PHONE_COURSES[0].code).toBe('MA 242');
    // MA 242's weakest started concept is the one the steps follow.
    expect(weakestOf(PHONE_COURSES[0]).name).toBe('Eigenvalues');
  });

  it('is step 1: a button per class swaps the map in place, its weakest concept named', () => {
    render(<PhoneSteps />);
    const map = screen.getByTestId('landing-phone-steps').querySelector<HTMLElement>('[data-step="map"]')!;
    expect(within(map).getByRole('img', { name: 'MA 242 concept map' })).toBeTruthy();
    expect(map.textContent).toContain('Eigenvalues');
    const cs = within(map).getByRole('button', { name: 'CS 112' });
    expect(cs.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(cs);
    expect(cs.getAttribute('aria-pressed')).toBe('true');
    expect(within(map).getByRole('img', { name: 'CS 112 concept map' })).toBeTruthy();
    expect(map.textContent).toContain(weakestOf(PHONE_COURSES[1]).name);
    // Picking a class moves no deck.
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('the phone steps', () => {
  it('is the one phone section: one heading, five step cards, lines in place of chips', () => {
    render(<PhoneSteps />);
    const section = screen.getByTestId('landing-phone-steps');
    expect(within(section).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['One map for every class']);
    expect(within(section).getAllByRole('group', { name: /^Step/ })).toHaveLength(5);
    expect(section.textContent).toContain('Step 1 of 5');
    const bars = within(screen.getByTestId('phone-steps-progress')).getAllByRole('button');
    expect(bars.map((b) => b.getAttribute('aria-label'))).toEqual(['Step 1: Map', 'Step 2: Ask', 'Step 3: Check', 'Step 4: Grow', 'Step 5: Branch']);
    expect(bars[0].getAttribute('aria-current')).toBe('step');
    // Every bar is a whole touch target.
    for (const b of bars) expect(b.className).toContain('h-11');
    // Only the lines: no arrows.
    expect(screen.queryByRole('button', { name: /previous step|next step/i })).toBeNull();
  });

  it('a line moves the deck, and nothing pins the page', () => {
    render(<PhoneSteps />);
    fireEvent.click(screen.getByRole('button', { name: 'Step 3: Check' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('landing-phone-steps').textContent).toContain('Step 3 of 5');
    fireEvent.click(screen.getByRole('button', { name: 'Step 4: Grow' }));
    expect(screen.getByRole('button', { name: 'Step 4: Grow' }).getAttribute('aria-current')).toBe('step');
    // The section is plain flow: no sticky screen, no scroll track.
    const section = screen.getByTestId('landing-phone-steps');
    expect(section.querySelector('.sticky, [data-stage-track]')).toBeNull();
  });

  it('checks the one question and carries the answer into Grow', () => {
    render(<PhoneSteps />);
    const check = screen.getByTestId('landing-phone-steps').querySelector<HTMLElement>('[data-step="check"]')!;
    const go = within(check).getByRole('button', { name: 'Check answer' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    const q = THREAD_QUESTIONS[0];
    fireEvent.click(within(check).getAllByRole('radio')[q.correct]);
    fireEvent.click(go);
    expect(check.textContent).toContain(q.explanation);
    // Only the pick (here the right answer) is left.
    expect(within(check).getAllByRole('radio')).toHaveLength(1);
    const grow = screen.getByTestId('landing-phone-steps').querySelector<HTMLElement>('[data-step="grow"]')!;
    expect(grow.textContent).toContain(`${Math.round(afterAnswer(true) * 100)}%`);
    fireEvent.click(within(check).getByRole('button', { name: 'See your map update' }));
    expect(screen.getByRole('button', { name: 'Step 4: Grow' }).getAttribute('aria-current')).toBe('step');
  });
});

describe('the phone switch', () => {
  it('is Tailwind’s sm edge, the one the CSS builds use', () => {
    expect(PHONE_QUERY).toBe('(max-width: 639px)');
  });

  it('drops the hero’s pinned runway on a phone, where no 3D map takes its points', () => {
    render(<HeroSection>hero</HeroSection>);
    const section = screen.getByText('hero').closest('section')!;
    expect(HERO_PHONE).toBe('max-sm:motion-safe:h-svh');
    expect(section.className).toContain(HERO_PHONE);
  });
});
