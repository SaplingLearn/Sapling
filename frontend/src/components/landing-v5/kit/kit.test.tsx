// @vitest-environment jsdom
/**
 * The landing kit: the section shell's heading wiring and options, the
 * frame's roles, lazy mount and keyboard reach, the act keeping all four
 * lines readable and pinning only with motion, and the closing sections.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { resetThreadMastery } from '@/lib/landing/thread';
import { Answers, CONSTELLATION_BEATS, Constellation, Ending, LandingSection, ProductFrame } from '.';
import { footOpacity } from './Constellation';
import { TOUCH_LINK } from './typography';

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

describe('LandingSection', () => {
  it('is labelled by its statement, one heading node, with the sentence beside it', () => {
    render(<LandingSection id="tutor" statement="It asks before it tells." sentence="One sentence." layout="piece-right"><div data-testid="piece" /></LandingSection>);
    const section = document.getElementById('tutor')!;
    const heading = screen.getByRole('heading', { level: 2 });
    expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(heading.childNodes).toHaveLength(1);
    expect(screen.getByText('One sentence.')).toBeTruthy();
    expect(within(section).getByTestId('piece')).toBeTruthy();
  });
});

describe('ProductFrame', () => {
  it('names an operable frame as a group, and mounts its component once near (static under reduced motion)', async () => {
    const child = vi.fn((stage: string) => <p>stage {stage}</p>);
    render(<ProductFrame name="Quiz" summary="A quiz." role="operable" touch="interactive" reserve="h-40">{child}</ProductFrame>);
    const frame = screen.getByRole('group', { name: 'Quiz' });
    expect(frame.getAttribute('aria-describedby')).toBeTruthy();
    expect(await screen.findByText('stage static')).toBeTruthy();
  });

  it('shows an illustrative frame as one image with its inside inert', async () => {
    render(<ProductFrame name="Graph" summary="A graph." role="illustrative" touch="scroll-through" reserve="h-40">{() => <button type="button">inside</button>}</ProductFrame>);
    const frame = screen.getByRole('img', { name: 'Graph' });
    await screen.findByText('inside');
    expect(frame.querySelector('[inert]')).toBeTruthy();
  });
});

describe('ProductFrame keyboard reach', () => {
  const RealIO = globalThis.IntersectionObserver;
  const realRects = Element.prototype.getClientRects;
  afterEach(() => {
    globalThis.IntersectionObserver = RealIO;
    Element.prototype.getClientRects = realRects;
  });

  it('holds the frame’s place in the tab order before it mounts, and hands focus to its first control', async () => {
    // A frame far below: the observers never report it near.
    globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver;
    Element.prototype.getClientRects = function () { return [{}] as unknown as DOMRectList; };
    Element.prototype.scrollIntoView = () => {};
    render(<ProductFrame name="Quiz" summary="A quiz." role="operable" touch="interactive" reserve="h-40">{() => <button type="button">first control</button>}</ProductFrame>);
    const standIn = screen.getByRole('button', { name: 'Go to the quiz' });
    expect(screen.queryByText('first control')).toBeNull();
    act(() => standIn.focus());
    const control = await screen.findByText('first control');
    await vi.waitFor(() => expect(document.activeElement).toBe(control));
    expect(screen.queryByRole('button', { name: 'Go to the quiz' })).toBeNull();
  });
});

describe('LandingSection options', () => {
  it('can go without its entrance, with tight air, and its heading is one line in one node', () => {
    render(<LandingSection id="a" statement="Common questions" layout="text" entrance={false} spacing="tight" />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.childNodes).toHaveLength(1);
    expect(heading).toHaveTwStyle({ whiteSpace: 'nowrap', maxWidth: '100%' });
    expect(heading.className).not.toMatch(/part|statement/);
    expect(document.getElementById('a')!.className).toContain('py-[clamp(48px,_7.5vh,_72px)]');
  });
});

describe('Constellation', () => {
  it('keeps all four lines in the accessibility tree, under one heading, with a skip link', () => {
    render(<Constellation skipTo="next" />);
    const section = screen.getByTestId('landing-constellation');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Your semester, one map');
    const lines = within(section).getAllByRole('listitem').map((li) => li.textContent);
    for (const beat of CONSTELLATION_BEATS) expect(lines.some((l) => l?.startsWith(beat.text))).toBe(true);
    expect(screen.getByRole('link', { name: 'Skip the animation' }).getAttribute('href')).toBe('#next');
  });

  it('pins only with motion allowed, on a full or a short runway', () => {
    const { rerender } = render(<Constellation />);
    const section = () => screen.getByTestId('landing-constellation');
    expect(section().className).toContain('motion-safe:md:h-[270vh]');
    expect(section().className).not.toMatch(/(^| )md:h-/);
    rerender(<Constellation runway="short" handoff />);
    expect(section().dataset.runway).toBe('short');
    expect(section().className).toContain('motion-safe:md:h-[215vh]');
  });
});

describe('the closing sections', () => {
  it('Answers: cheating, wrong answers, ChatGPT and files, under the guardrail', () => {
    render(<Answers />);
    const questions = screen.getAllByRole('button').map((b) => b.textContent);
    expect(questions).toEqual([
      'Isn’t using AI to study just cheating?',
      'What if the AI gets something wrong?',
      'How is this different from just using ChatGPT?',
      'What happens to my notes and documents?',
    ]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Common questions');
    expect(document.body.textContent).not.toMatch(/TeachBack|Socratic/);
  });

  it('Ending: the largest words, the beta terms, and "Join the beta" unless the page gives a label', () => {
    const onBeta = vi.fn();
    const { rerender } = render(<Ending onBeta={onBeta} />);
    fireEvent.click(screen.getByRole('button', { name: 'Join the beta' }));
    expect(onBeta).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Free during the beta/)).toBeTruthy();
    rerender(<Ending onBeta={onBeta} ctaLabel="Sign up" />);
    expect(screen.getByTestId('final-cta').textContent).toBe('Sign up');
  });

});

describe('the kit on a phone', () => {
  it('stands the questions’ squirrel clear below the statement, which keeps its size', () => {
    render(<Answers squirrel entrance={false} />);
    // The questions (and the squirrel on their top rule) start lower on a
    // phone; the statement's own box is not narrowed, so the one-line fit
    // leaves its size alone.
    const questions = screen.getByTestId('squirrel-answers').parentElement!.parentElement!;
    expect(questions).toHaveClass('max-sm:mt-9');
    expect(screen.getByRole('heading', { level: 2 }).className).not.toContain('max-w-[calc');
    // The squirrel's height is px on a phone: that room grows with the
    // reader's text size (rem), and the squirrel must not grow with it.
    expect(screen.getByTestId('squirrel-answers')).toHaveClass('h-[56px]');
    expect(screen.getByTestId('squirrel-answers')).not.toHaveClass('h-14');
    cleanup();
    // No squirrel, nothing to clear.
    render(<Answers entrance={false} />);
    expect(screen.getByTestId('landing-faq-0').closest('section')!.innerHTML).not.toContain('max-sm:mt-9');
  });

  it('gives the FAQ link a full-size target on a touch screen, without moving the line', () => {
    render(<Answers entrance={false} />);
    const link = screen.getByRole('link', { name: 'Read the full FAQ' });
    for (const cls of TOUCH_LINK.split(/\s+/)) expect(link).toHaveClass(cls);
    // An overlay on touch only: 12 px past the words above and below.
    expect(TOUCH_LINK).toContain('[@media(pointer:coarse)]:after:inset-y-[-12px]');
    expect(TOUCH_LINK.split(/\s+/).filter((cls) => !cls.startsWith('[@media(pointer:coarse)]:'))).toEqual(['relative']);
  });

  it('fades the map’s caption on a short window, where it would ride up over the map', () => {
    // A phone held sideways: 390 px tall.
    expect(footOpacity(0, 390)).toBe('');
    expect(footOpacity(-18, 390)).toBe('0.500');
    expect(footOpacity(-36, 390)).toBe('0.000');
    expect(footOpacity(-200, 390)).toBe('0.000');
    // A window with room keeps the caption whole as it rides up.
    expect(footOpacity(-200, 844)).toBe('');
    expect(footOpacity(-200, 520)).toBe('');
  });
});
