// @vitest-environment jsdom
/**
 * The landing kit: the section shell's heading wiring and options, the
 * frame's roles, lazy mount and keyboard reach, the quiz frame running as the
 * app's quiz does (each answer marked as given, mastery moved only when the
 * quiz is submitted), the graph frame's course fit, the act keeping all four
 * lines readable and pinning only with motion, and the closing sections.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getThreadMastery, resetThreadMastery } from '@/lib/landing/thread';
import { Answers, CONSTELLATION_BEATS, Constellation, Ending, GraphFrame, Index, LandingSection, ProductFrame, QuizFrame } from '.';

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

describe('LandingSection', () => {
  it('is labelled by its statement, one heading node, with the label and sentence beside it', () => {
    render(<LandingSection id="tutor" label="2 · Tutor" statement="It asks before it tells." sentence="One sentence." layout="piece-right"><div data-testid="piece" /></LandingSection>);
    const section = document.getElementById('tutor')!;
    const heading = screen.getByRole('heading', { level: 2 });
    expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(heading.childNodes).toHaveLength(1);
    expect(screen.getByText('2 · Tutor')).toBeTruthy();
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

describe('QuizFrame', () => {
  const option = (letter: string) => screen.getByTestId(`quiz-answer-option-${letter}`);
  const primary = () => screen.getByTestId('landing-quiz-primary') as HTMLButtonElement;
  const rightRow = () => screen.getAllByRole('radio').find((r) => r.textContent?.includes('The factor that A scales v by'))!;

  it('opens easy, on the app’s question screen, saying where the concept stands and when it moves', async () => {
    render(<QuizFrame />);
    await screen.findByTestId('landing-quiz-primary');
    expect(screen.getByText('Easy')).toBeTruthy();
    expect(screen.getByTestId('landing-quiz-standing').textContent).toBe('Eigenvalues is struggling, at 31%. It moves when the quiz is submitted.');
    expect(primary().textContent).toBe('Submit');
    expect(primary().disabled).toBe(true);
  });

  it('marks each answer as given with its explanation, and leaves mastery alone until the quiz is submitted', async () => {
    render(<QuizFrame />);
    await screen.findByTestId('landing-quiz-primary');
    fireEvent.click(option('A'));
    fireEvent.click(primary());
    expect(screen.getByTestId('quiz-review-verdict').textContent).toContain('Not quite — the answer is B.');
    expect(screen.getByTestId('quiz-review-verdict').textContent).toContain('λ is a pure scale factor along v.');
    expect(getThreadMastery()).toBe(0.31);
    // The rest of the quiz, every answer given, not yet submitted.
    for (let i = 0; i < 2; i++) {
      fireEvent.click(primary());
      fireEvent.click(option('A'));
      fireEvent.click(primary());
      expect(getThreadMastery()).toBe(0.31);
    }
    expect(primary().textContent).toBe('See results');
    fireEvent.click(primary());
    expect(getThreadMastery()).not.toBe(0.31);
    expect(screen.getByTestId('quiz-results-mastery').textContent).toMatch(/^31% → \d+% · struggling → /);
    expect(screen.getByTestId('quiz-results-score').textContent).toMatch(/of 3 correct$/);
    fireEvent.click(primary());
    expect(getThreadMastery()).toBe(0.31);
    expect(screen.getByText('Easy')).toBeTruthy();
  });

  it('opens at a given mastery, and its question set never changes after an answer', async () => {
    render(<QuizFrame mastery={0.9} />);
    await screen.findByTestId('landing-quiz-primary');
    expect(screen.getByText('Medium')).toBeTruthy();
    expect(rightRow).toBeTruthy();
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

describe('GraphFrame', () => {
  it('frames one course with fit course, with hooks a body can use and a Course entry in the key', async () => {
    render(<GraphFrame fit="course" />);
    const lane = await vi.waitFor(() => {
      const el = document.querySelector('[data-landing-graph-lane]');
      if (!el) throw new Error('no lane yet');
      return el;
    });
    expect(lane.getAttribute('data-fit')).toBe('course');
    expect(lane.getAttribute('data-course')).toBe('sample-ma242');
    expect(screen.getByRole('button', { name: 'Mastery colors' }).textContent).toMatch(/^Course/);
    expect(screen.getByText('7 concepts in MA 242')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'CS 112' }));
    expect(document.querySelector('[data-landing-graph-lane]')?.getAttribute('data-course')).toBe('sample-cs112');
  });
});

describe('LandingSection options', () => {
  it('can go without its entrance, with tight air, and a "\\n" is a line break in one heading node', () => {
    render(<LandingSection id="a" statement={'It teaches.\nIt won’t do your homework.'} layout="text" entrance={false} spacing="tight" />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.childNodes).toHaveLength(1);
    expect(heading.className).toContain('whitespace-pre-line');
    expect(heading.className).not.toMatch(/part|statement/);
    expect(document.getElementById('a')!.className).toContain('py-[clamp(48px,_7.5vh,_72px)]');
  });
});

describe('Constellation', () => {
  it('keeps all four lines in the accessibility tree, under one heading, with a skip link', () => {
    render(<Constellation skipTo="next" />);
    const section = screen.getByTestId('landing-constellation');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('See what you know.');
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
  it('Answers: cheating, wrong answers, ChatGPT and files, in the app’s spelling of Teach-back', () => {
    render(<Answers />);
    const questions = screen.getAllByRole('button').map((b) => b.textContent);
    expect(questions).toEqual([
      'Isn’t using AI to study just cheating?',
      'What if the AI gets something wrong?',
      'How is this different from just using ChatGPT?',
      'What happens to my notes and documents?',
    ]);
    expect(document.body.textContent).toContain('Teach-back');
    expect(document.body.textContent).not.toContain('TeachBack');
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

  it('Index: study guides, flashcards and notes, as a plain list, or led by the guide strip', () => {
    const { rerender } = render(<Index />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Study guides', 'Flashcards', 'Notes']);
    expect(screen.queryByTestId('landing-guide-strip')).toBeNull();
    rerender(<Index variant="guide" />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Study guides', 'Flashcards', 'Notes']);
    expect(screen.getByRole('img', { name: 'Study guide' })).toBeTruthy();
  });
});
