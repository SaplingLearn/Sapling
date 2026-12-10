// @vitest-environment jsdom
/**
 * The 'stage' body rendered: the stacked page (what jsdom, phones and
 * reduced motion get) in order, each step a numbered chapter labelled by its
 * line, with the stake said; Grow's verdict following the
 * visitor's quiz; the stage's quiz, at both fits, moving mastery only when
 * it is submitted, by the app's rule, and handing on to Grow; the pinned
 * views' way on for a keyboard; and the tutor saying what it is doing
 * before its recorded reply. The act, the guide strip and the graph's
 * renderer are stood in for: their own tests cover them.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { THREAD_START_MASTERY, getThreadMastery, resetThreadMastery, setThreadMastery } from '@/lib/landing/thread';

const motion = vi.hoisted(() => ({ reduced: true }));
vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => motion.reduced }));
vi.mock('@/components/graph/KnowledgeGraph', () => ({ KnowledgeGraph: () => <div data-testid="graph-stub" /> }));
// The renderer itself too (a section after the loop draws it directly): its
// lazy chunk would otherwise arrive after the test environment is gone.
vi.mock('@/components/graph/KnowledgeGraph2D', () => ({ KnowledgeGraph2D: () => <div data-testid="graph-stub" /> }));
vi.mock('../../kit', async (importOriginal) => {
  const kit = await importOriginal<typeof import('../../kit')>();
  return {
    ...kit,
    Constellation: ({ skipTo, handoff, runway }: { skipTo?: string; handoff?: boolean; runway?: string }) => (
      <section id="constellation" aria-labelledby="constellation-title" data-handoff={String(Boolean(handoff))} data-runway={runway}>
        <h2 id="constellation-title">Your semester, one map</h2>
        <a href={`#${skipTo}`}>Skip the animation</a>
      </section>
    ),
  };
});

import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { toLandingPosts } from '@/lib/landing/content';
import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';
import { Body } from './Body';
import { Layer } from './pinnedParts';
import { StageQuiz, type QuizFit } from './StageQuiz';
import { StageTutor } from './StageTutor';
import { SEARCHED, SEARCHING } from './useLastReply';
import { useStageQuiz } from './useStageQuiz';

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
  cleanup();
  resetThreadMastery();
  motion.reduced = true;
  vi.useRealTimers();
});

describe('the stage body, stacked', () => {
  it('leads the journal with the founding story and rails the others; with no posts it leaves the section out', () => {
    const { unmount } = render(<Body onBeta={() => {}} posts={toLandingPosts(JOURNAL_FIXTURES)} />);
    const journal = document.getElementById('journal')!;
    const links = [...journal.querySelectorAll('a[href^="/news/"]')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/news/why-we-built-sapling', '/news/the-map-we-keep-for-ourselves', '/news/how-the-knowledge-graph-works']);
    unmount();
    render(<Body onBeta={() => {}} posts={[]} />);
    expect(document.getElementById('journal')).toBeNull();
    expect(document.getElementById('answers')).not.toBeNull();
  });

  it('runs act, loop, the app’s reel, the features, journal, answers, ending; the act hands off on its short runway', () => {
    render(<Body onBeta={() => {}} posts={toLandingPosts(JOURNAL_FIXTURES)} />);
    // The phone's two sections stay on the page, hidden above `sm` by CSS,
    // until the window is known to be a phone (phone/).
    expect([...document.querySelectorAll('section')].map((s) => s.id)).toEqual(['constellation', 'semester', 'steps', 'loop', 'dashboard', 'features', 'journal', 'answers', 'cta']);
    expect(document.getElementById('semester')!.className).toContain('sm:hidden');
    expect(document.getElementById('constellation')!.parentElement!.className).toContain('max-sm:hidden');
    expect(document.getElementById('loop')!.className).toContain('max-sm:hidden');
    expect([...document.getElementById('after-loop')!.querySelectorAll('section')].map((s) => s.id)).toEqual(['dashboard']);
    const act = document.getElementById('constellation')!;
    expect(act.dataset.handoff).toBe('true');
    expect(act.dataset.runway).toBe('short');
    expect(document.getElementById('cta-title')!.textContent).toBe('Start growing');
  });

  it('on a phone mounts only the phone sections: no 3D act, no stage', () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(max-width: 639px)', media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      render(<Body onBeta={() => {}} posts={[]} />);
      const ids = [...document.querySelectorAll('section')].map((s) => s.id);
      expect(ids.slice(0, 3)).toEqual(['semester', 'steps', 'dashboard']);
      expect(document.getElementById('constellation')).toBeNull();
      expect(document.getElementById('loop')).toBeNull();
    } finally {
      window.matchMedia = real;
    }
  });

  it('tells the loop as five numbered chapters in the rail’s type, each with its line', () => {
    render(<Body onBeta={() => {}} />);
    const loop = document.getElementById('loop')!;
    expect(document.getElementById(loop.getAttribute('aria-labelledby')!)!.textContent).toBe('Fix a weak topic');
    const chapters = within(loop).getAllByRole('listitem').filter((li) => li.id.startsWith('loop-'));
    expect(chapters.map((c) => c.id)).toEqual(['loop-map', 'loop-ask', 'loop-check', 'loop-grow', 'loop-branch']);
    expect(chapters.map((c) => within(c).getByRole('heading', { level: 3 }).textContent)).toEqual(['1Map', '2Ask', '3Check', '4Grow', '5Branch']);
    expect(within(chapters[0]).getByTestId('landing-stage-chapter-line').textContent).toBe('See which topics you’re weak on');
    expect(screen.queryByTestId('landing-stage-stake')).toBeNull();
    expect(screen.queryByTestId('landing-stage-scope')).toBeNull();
    expect(within(document.getElementById('loop-check')!).getByTestId('landing-quiz')).toBeTruthy();
  });

  it('shows Map and Grow as different pictures, and the tutor as a recording', async () => {
    render(<Body onBeta={() => {}} />);
    await screen.findByTestId('landing-stage-recorded');
    const lanes = [...document.querySelectorAll<HTMLElement>('[data-landing-graph-lane]')];
    expect(lanes.map((l) => l.dataset.view)).toEqual(['semester', 'neighbourhood', 'neighbourhood']);
    expect(screen.getByTestId('landing-stage-recorded').textContent).toBe('Recorded session');
    // The app's tutor has no modes to switch between: no mode row.
    expect(screen.queryByRole('group', { name: 'Tutor mode' })).toBeNull();
  });

  it('says what Grow does, whatever the visitor scores (the graph’s foot says the result)', () => {
    render(<Body onBeta={() => {}} />);
    const grow = () => within(document.getElementById('loop-grow')!).getByTestId('landing-stage-chapter-line').textContent;
    expect(grow()).toBe('Your map updates with each answer');
    act(() => setThreadMastery(0.2));
    expect(grow()).toBe('Your map updates with each answer');
  });

  it('sends Grow’s next steps where they say: the tutor’s recording, or the quiz started over', async () => {
    render(<Body onBeta={() => {}} />);
    act(() => setThreadMastery(0.2));
    const growChapter = document.getElementById('loop-grow')!;
    fireEvent.click(await within(growChapter).findByTestId('landing-stage-ask-tutor'));
    expect(document.activeElement?.id).toBe('loop-ask-title');
    expect(within(growChapter).getByTestId('landing-stage-ask-tutor').textContent).toBe('See the tutor');
    fireEvent.click(within(growChapter).getByTestId('landing-stage-try-again'));
    expect(document.activeElement?.id).toBe('loop-check-title');
    expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
  });
});

function Quiz({ fit, onSeeMap }: { fit: QuizFit; onSeeMap: () => void }) {
  const state = useStageQuiz(THREAD_START_MASTERY);
  return <StageQuiz fit={fit} state={state} opening={THREAD_START_MASTERY} onSeeMap={onSeeMap} />;
}

describe('the stage’s quiz', () => {
  it.each(['frame', 'grow'] as const)('(%s) marks each answer as given, moves mastery only at See results by the app’s rule, then hands on to Grow', (fit) => {
    const onSeeMap = vi.fn();
    render(<Quiz fit={fit} onSeeMap={onSeeMap} />);
    const primary = () => screen.getByTestId('landing-quiz-primary') as HTMLButtonElement;
    fireEvent.pointerDown(screen.getByTestId('landing-quiz-screen'));
    expect(screen.getByTestId('landing-quiz-standing').textContent).toContain('It moves when the quiz is submitted.');
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByTestId('quiz-answer-option-A'));
      fireEvent.click(primary());
      expect(screen.getByTestId('quiz-review-verdict').textContent).toBeTruthy();
      expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
      fireEvent.click(primary());
    }
    expect(screen.getByTestId('landing-quiz-screen').dataset.phase).toBe('results');
    // A on each: the easy question 1 (key B) wrong, then 2 and 4 right.
    const after = masteryAfterSubmit(THREAD_START_MASTERY, [false, true, true]);
    expect(getThreadMastery()).toBe(after);
    expect(screen.getByTestId('landing-quiz-outcome').textContent).toContain(`${Math.round(after * 100)}%`);
    // The results take focus, a heading under the stage's steps, and the
    // filled button under the reader's finger goes on to the map: Start
    // again is a quiet link.
    expect(document.activeElement?.tagName).toBe('H2');
    expect(document.activeElement?.getAttribute('aria-level')).toBe('4');
    expect(document.activeElement?.textContent).toBe('Eigenvalues');
    expect(screen.queryByTestId('landing-quiz-primary')).toBeNull();
    fireEvent.click(screen.getByTestId('landing-stage-see-map'));
    expect(onSeeMap).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('landing-quiz-restart'));
    expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
  });
});

describe('the pinned stage’s views', () => {
  it('lead a keyboard on: Tab past a view’s end goes into the next step', () => {
    const go = vi.fn();
    render(
      <Layer on name="Knowledge graph" summary="A map." testid="layer" next={{ name: 'Ask', go }}>
        <button type="button">Colours</button>
      </Layer>,
    );
    expect(screen.getByTestId('landing-stage-next').textContent).toBe('Next: Ask');
    act(() => screen.getByTestId('landing-stage-onward').focus());
    expect(go).toHaveBeenCalledOnce();
  });

  it('are out of reach while not shown', () => {
    render(
      <Layer on={false} name="Quiz" summary="A quiz." testid="layer" next={{ name: 'Grow', go: () => {} }}>
        <button type="button">A</button>
      </Layer>,
    );
    const layer = screen.getByTestId('layer');
    expect(layer.hasAttribute('inert')).toBe(true);
    expect(layer.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('the pinned stage’s tutor', () => {
  it('shows the search before the recorded reply, keeps it over the reply, then offers Replay', () => {
    motion.reduced = false;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    render(<StageTutor run finished={false} />);
    expect(screen.getByText(SEARCHING)).toBeTruthy();
    expect(screen.getByTestId('landing-stage-replay').textContent).toBe('Show all');
    act(() => vi.advanceTimersByTime(700));
    act(() => vi.advanceTimersByTime(700));
    expect(screen.queryByText(SEARCHING)).toBeNull();
    expect(screen.getByText(SEARCHED)).toBeTruthy();
    expect(screen.getByTestId('landing-stage-replay').textContent).toBe('Replay');
  });

  it('opens finished when it is entered late', () => {
    motion.reduced = false;
    render(<StageTutor run finished />);
    expect(screen.queryByText(SEARCHING)).toBeNull();
    expect(screen.getByText(SEARCHED)).toBeTruthy();
    expect(screen.getByTestId('landing-stage-replay').textContent).toBe('Replay');
  });
});
