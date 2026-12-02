// @vitest-environment jsdom
/**
 * The landing page's live pieces run the app's own components on a sample
 * semester. What is tested here is what the page adds around them: the
 * sample graph is well formed, the quiz walks its three questions with the
 * question screen's own states, and the tutor's session replays in order.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { SAMPLE_CONCEPT_COUNT, SAMPLE_COURSE_COUNT, SAMPLE_GRAPH, SAMPLE_SESSIONS } from '@/lib/landing/sampleCourse';
import { Answers } from './Answers';
import { QuizMoment } from './QuizMoment';
import { useReplay } from './TutorMoment';

afterEach(cleanup);

describe('the sample semester', () => {
  it('is a graph the app can draw: one hub per course, every edge between known nodes', () => {
    const ids = new Set(SAMPLE_GRAPH.nodes.map((n) => n.id));
    expect(ids.size).toBe(SAMPLE_GRAPH.nodes.length);
    expect(SAMPLE_GRAPH.nodes.filter((n) => n.is_subject_root)).toHaveLength(SAMPLE_COURSE_COUNT);
    expect(SAMPLE_GRAPH.nodes.filter((n) => !n.is_subject_root)).toHaveLength(SAMPLE_CONCEPT_COUNT);
    for (const edge of SAMPLE_GRAPH.edges) {
      expect(ids.has(edge.source)).toBe(true);
      expect(ids.has(edge.target)).toBe(true);
    }
  });

  it('gives every concept the tier its score earns', () => {
    for (const n of SAMPLE_GRAPH.nodes.filter((node) => !node.is_subject_root)) {
      const expected = n.mastery_score <= 0 ? 'unexplored' : n.mastery_score >= 0.75 ? 'mastered' : n.mastery_score >= 0.4 ? 'learning' : 'struggling';
      expect(n.mastery_tier).toBe(expected);
    }
  });
});

describe('the landing quiz', () => {
  const option = (letter: string) => screen.getByTestId(`landing-quiz-option-${letter}`);
  const primary = () => screen.getByTestId('landing-quiz-primary') as HTMLButtonElement;

  it('cannot be submitted until an answer is chosen', () => {
    render(<QuizMoment />);
    expect(primary().textContent).toBe('Submit');
    expect(primary().disabled).toBe(true);
    fireEvent.click(option('B'));
    expect(option('B').getAttribute('aria-checked')).toBe('true');
    expect(primary().disabled).toBe(false);
  });

  it('marks a right answer on its row and says why', () => {
    render(<QuizMoment />);
    fireEvent.click(option('B'));
    fireEvent.click(primary());
    expect(option('B').getAttribute('aria-label')).toContain('correct answer');
    expect(screen.getByText('Correct')).toBeTruthy();
    expect(screen.getByText(/pure scale factor/)).toBeTruthy();
    expect(primary().textContent).toBe('Next');
  });

  it('marks a wrong answer and still shows the right one', () => {
    render(<QuizMoment />);
    fireEvent.click(option('A'));
    fireEvent.click(primary());
    expect(option('A').getAttribute('aria-label')).toContain('your answer, incorrect');
    expect(option('B').getAttribute('aria-label')).toContain('correct answer');
    expect(screen.getByText('Incorrect')).toBeTruthy();
    // A marked question no longer takes a different answer.
    fireEvent.click(option('C'));
    expect(option('C').getAttribute('aria-checked')).toBe('false');
  });

  it('steps the difficulty up, and starts again after the last question', () => {
    render(<QuizMoment />);
    expect(screen.getByText('Medium')).toBeTruthy();
    for (const letter of ['B', 'A']) {
      fireEvent.click(option(letter));
      fireEvent.click(primary());
      fireEvent.click(primary());
    }
    expect(screen.getByText('Hard')).toBeTruthy();
    fireEvent.click(option('B'));
    fireEvent.click(primary());
    expect(primary().textContent).toBe('Start again');
    fireEvent.click(primary());
    expect(screen.getByText('Medium')).toBeTruthy();
    expect(primary().textContent).toBe('Submit');
    expect(primary().disabled).toBe(true);
  });
});

describe('the landing FAQ', () => {
  it('opens one answer at a time, and closes it again', () => {
    render(<Answers />);
    const first = screen.getByTestId('landing-faq-0');
    const second = screen.getByTestId('landing-faq-1');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(second);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the tutor modes', () => {
  it('are the Tutor screen\'s three, each with a session that ends on the tutor', () => {
    expect(SAMPLE_SESSIONS.map((s) => s.name)).toEqual(['Socratic', 'Expository', 'Teach-back']);
    for (const session of SAMPLE_SESSIONS) {
      expect(session.turns.at(-1)?.role).toBe('assistant');
    }
  });
});

const SOCRATIC = SAMPLE_SESSIONS[0].turns;

describe('the tutor replay', () => {
  const realMatchMedia = window.matchMedia;
  /** vitest.setup.ts answers "reduce" by default; these tests pick. */
  const motion = (reduced: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = realMatchMedia;
  });

  it('says nothing until it is told to run', () => {
    motion(false);
    const { result } = renderHook(() => useReplay(false, SOCRATIC));
    act(() => { vi.advanceTimersByTime(20000); });
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.streaming).toBeNull();
  });

  it('streams the tutor in, word by word, then settles each line in order', async () => {
    motion(false);
    const { result } = renderHook(() => useReplay(true, SOCRATIC));
    // The tutor speaks first: "thinking", then the line building up.
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(result.current.streaming).toBe('');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.streaming).toMatch(/^Before we/);
    expect(result.current.messages).toHaveLength(0);

    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(result.current.streaming).toBeNull();
    expect(result.current.messages.map((m) => m.content)).toEqual(SOCRATIC.map((t) => t.text));
    expect(result.current.messages.map((m) => m.role)).toEqual(['assistant', 'user', 'assistant', 'user', 'assistant']);
  });

  it('with reduced motion, shows the whole session at once', async () => {
    motion(true);
    const { result } = renderHook(() => useReplay(true, SOCRATIC));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.messages).toHaveLength(SOCRATIC.length);
    expect(result.current.streaming).toBeNull();
  });
});
