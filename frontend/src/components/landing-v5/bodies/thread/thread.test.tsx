// @vitest-environment jsdom
/**
 * The Thread body: the loop's chapters in order, named by the loop's words
 * and each labelled by its statement; every sentence true of what is beside
 * it (the map's follows the quiz); the page opening Eigenvalues at 42% and
 * the quiz moving it by the app's own amounts; the act handing off before
 * the pin lets go; the tail in the page's own index (the study guide's
 * crop in its row) and answers (no claim the app does not back); motion in the loop only; and
 * the Check chapter's payoff, which follows the quiz frame in reading and
 * tab order, says where Eigenvalues stands from the start and what the
 * quiz did once it is submitted. The live frames are stood in for: their
 * own tests cover them.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tutorStepLabel } from '@/components/chat/ChatPanel';
import { THREAD_OPENING } from '@/lib/landing/bodies/thread/quiz';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_START_MASTERY, getThreadMastery, resetThreadMastery, setThreadMastery } from '@/lib/landing/thread';

vi.mock('../../kit', async (importOriginal) => {
  const kit = await importOriginal<typeof import('../../kit')>();
  return {
    ...kit,
    Constellation: ({ skipTo, handoff }: { skipTo?: string; handoff?: boolean }) => (
      <section id="constellation" aria-labelledby="constellation-title" data-handoff={String(Boolean(handoff))}>
        <h2 id="constellation-title">See what you know.</h2>
        <a href={`#${skipTo}`}>Skip the animation</a>
      </section>
    ),
    GraphFrame: ({ fit }: { fit?: string }) => <div data-testid="landing-graph-frame" data-fit={fit} />,
  };
});
vi.mock('./ThreadGuide', () => ({
  ThreadGuide: () => <div data-testid="landing-guide-strip" role="img" aria-label="Study guide" />,
}));
vi.mock('./ThreadTutor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ThreadTutor')>()),
  ThreadTutor: () => <div data-testid="landing-tutor-frame" />,
}));
vi.mock('./ThreadQuiz', () => ({
  ThreadQuiz: ({ mastery }: { mastery: number }) => (
    <div data-testid="landing-quiz" data-mastery={mastery}>
      <button type="button">Submit</button>
    </div>
  ),
}));

import { Body } from './Body';
import { BACK_TO_MAP, CHAPTERS, ENDING, MAP_SENTENCE_ROOM, SCOPE_LINE, mapSentence, payoffLine, standingLine } from './copy';
import { HUB_DOWN, LEAD_NAME_ONLY, NAMED } from './graphClasses';
import { AI_WRONG, CHEATING, FILES, THREAD_FAQS } from './ThreadAnswers';
import { SEARCHING } from './ThreadTutor';
import { useThreadQuiz } from './useThreadQuiz';

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  window.scrollTo = (() => {}) as typeof window.scrollTo;
});

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

const section = (id: string) => document.getElementById(id)!;
const labelOf = (id: string) => section(id).querySelector('p')!.textContent;

describe('the Thread body', () => {
  it('follows the loop in order, every section labelled by its one-node statement', () => {
    render(<Body onBeta={() => {}} />);
    const ids = [...document.querySelectorAll('section')].map((s) => s.id);
    expect(ids).toEqual(['constellation', 'map', 'ask', 'check', 'also', 'answers', 'cta']);
    for (const id of ids) {
      const heading = document.getElementById(section(id).getAttribute('aria-labelledby')!)!;
      expect(heading.tagName).toBe('H2');
      expect(heading.childNodes).toHaveLength(1);
    }
    expect(screen.getByText('Skip the animation').getAttribute('href')).toBe('#map');
  });

  it('names the chapters by the loop’s own words, numbered', () => {
    render(<Body onBeta={() => {}} />);
    expect([labelOf('map'), labelOf('ask'), labelOf('check')]).toEqual(['1 Map', '2 Ask', '3 Check']);
  });

  it('opens the loop on what the map shows, not on the page', () => {
    render(<Body onBeta={() => {}} />);
    expect(document.getElementById('map-title')?.textContent).toBe('The map shows the weak spot.');
  });

  it('opens Eigenvalues at 42% while it is on the page, and gives the sample its own value back after', () => {
    const { unmount } = render(<Body onBeta={() => {}} />);
    expect(getThreadMastery()).toBe(THREAD_OPENING);
    expect(within(section('check')).getByTestId('landing-quiz').dataset.mastery).toBe(String(THREAD_OPENING));
    unmount();
    expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
  });

  it('hands off from the act before the pin lets go', () => {
    render(<Body onBeta={() => {}} />);
    expect(section('constellation').dataset.handoff).toBe('true');
  });

  it('puts the real frames in their chapters: the map cropped to its course, the tutor, the quiz', () => {
    render(<Body onBeta={() => {}} />);
    const [map] = within(section('map')).getAllByTestId('landing-graph-frame');
    expect(map.dataset.fit).toBe('course');
    expect(within(section('ask')).getByTestId('landing-tutor-frame')).toBeTruthy();
    expect(within(section('check')).getByTestId('landing-quiz')).toBeTruthy();
    expect(within(section('also')).getByTestId('landing-guide-strip')).toBeTruthy();
  });

  it('says it is a sample once, under the map', () => {
    render(<Body onBeta={() => {}} />);
    expect(within(section('map')).getByTestId('thread-scope').textContent).toBe(SCOPE_LINE);
    expect(document.body.textContent?.match(/sample/gi)).toHaveLength(1);
  });

  it('closes the thread, and says "Join the beta" unless the page imposes its label', () => {
    const { unmount } = render(<Body onBeta={() => {}} />);
    expect(document.getElementById('cta-title')?.textContent).toBe(ENDING);
    expect(screen.getByTestId('final-cta').textContent).toBe('Join the beta');
    unmount();
    render(<Body onBeta={() => {}} ctaLabel="Sign up" />);
    expect(screen.getByTestId('final-cta').textContent).toBe('Sign up');
  });

  it('keeps every sentence to about twenty words, and none says the next question adapts', () => {
    for (const s of [mapSentence(0.51), CHAPTERS.ask.sentence, CHAPTERS.check.sentence]) {
      expect(s.split(' ').length).toBeLessThanOrEqual(20);
      expect(s).not.toMatch(/next question/i);
    }
  });
});

describe('the coda', () => {
  it('reads as one index of three, the study guide’s crop in its own row', () => {
    render(<Body onBeta={() => {}} />);
    const items = within(section('also')).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('h3')?.textContent)).toEqual(['Study guides', 'Flashcards', 'Notes']);
    expect(within(items[0]).getByTestId('landing-guide-strip')).toBeTruthy();
  });
});

describe('the graphs’ presentation', () => {
  it('names the sample semester’s own concept and hubs', () => {
    expect(NAMED.concept).toBe(THREAD_CONCEPT_ID);
    expect(LEAD_NAME_ONLY).toContain(`"${THREAD_CONCEPT_ID}"`);
    const hubs = SAMPLE_GRAPH.nodes.filter((n) => n.is_subject_root);
    expect(hubs.length).toBeGreaterThan(0);
    for (const hub of hubs) expect(hub.id.startsWith(NAMED.hubPrefix)).toBe(true);
    expect(SAMPLE_GRAPH.nodes.filter((n) => !n.is_subject_root).some((n) => n.id.startsWith(NAMED.hubPrefix))).toBe(false);
    expect(HUB_DOWN).toContain(`[data-node-id^=${NAMED.hubPrefix}]`);
  });
});

describe('the map’s sentence', () => {
  it('has the exam’s stakes, and Eigenvalues struggling until the quiz moves it', () => {
    expect(mapSentence(THREAD_OPENING)).toBe('Exam 2 is in 3 days, and Eigenvalues is still struggling.');
    expect(mapSentence(0.51)).toBe('Exam 2 is in 3 days, and after your quiz Eigenvalues is learning, at 51%.');
  });

  it('is never longer than the room it holds, and the room is no text on the page', () => {
    for (let i = 0; i <= 100; i++) expect(mapSentence(i / 100).length).toBeLessThanOrEqual(MAP_SENTENCE_ROOM.length);
    render(<Body onBeta={() => {}} />);
    expect(document.body.textContent).not.toContain(MAP_SENTENCE_ROOM);
  });

  it('changes on the page when the quiz moves the concept', () => {
    render(<Body onBeta={() => {}} />);
    const sentence = screen.getByTestId('thread-map-sentence');
    expect(sentence.textContent).toBe(mapSentence(THREAD_OPENING));
    act(() => setThreadMastery(0.51));
    expect(sentence.textContent).toBe(mapSentence(0.51));
  });
});

describe('the payoff', () => {
  it('reads the standing, a tier change in sentence case, and a held tier by how much it moved', () => {
    expect(standingLine(THREAD_OPENING).text).toBe('Struggling, 42%');
    expect(payoffLine(THREAD_OPENING, 0.51).text).toBe('Struggling to learning');
    expect(payoffLine(THREAD_OPENING, 0.41).text).toBe('Still struggling, 42% to 41%');
  });

  it('shows the same graph beside the quiz, inert, after the quiz in the DOM and so in the tab order', () => {
    render(<Body onBeta={() => {}} />);
    const check = section('check');
    const mirror = within(check).getByTestId('thread-payoff-map');
    expect(mirror.hasAttribute('inert')).toBe(true);
    expect(mirror.getAttribute('aria-hidden')).toBe('true');
    expect(within(mirror).getByTestId('landing-graph-frame').dataset.fit).toBe('course');
    const quiz = within(check).getByTestId('landing-quiz');
    const payoff = within(check).getByTestId('thread-payoff');
    expect(quiz.compareDocumentPosition(payoff) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says where Eigenvalues stands from the start, then what moved, with the way back', () => {
    render(<Body onBeta={() => {}} />);
    const standing = screen.getByTestId('thread-payoff-line');
    expect(standing.textContent).toBe('Eigenvalues: Struggling, 42%');
    expect(standing.parentElement?.getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByTestId('thread-back-to-map')).toBeNull();
    act(() => setThreadMastery(0.51));
    expect(screen.getByTestId('thread-payoff-line').textContent).toBe('Eigenvalues: Struggling to learning');
    const link = screen.getByTestId('thread-back-to-map');
    expect(link.textContent).toBe(BACK_TO_MAP);
    expect(link.getAttribute('href')).toBe('#map');
    fireEvent.click(link);
    expect(document.activeElement?.id).toBe('map-title');
    act(() => setThreadMastery(THREAD_OPENING));
    expect(screen.queryByTestId('thread-back-to-map')).toBeNull();
  });
});

describe('the quiz', () => {
  it('moves Eigenvalues by the app’s amounts on See results, and only then; Start again opens it where it was', () => {
    setThreadMastery(THREAD_OPENING);
    const { result } = renderHook(() => useThreadQuiz(THREAD_OPENING));
    for (let i = 0; i < 3; i++) {
      const q = result.current.quiz;
      const key = q.bank.find((b) => b.id === q.items[q.cursor].question.id)!.correct;
      act(() => result.current.actions.select(key));
      act(() => result.current.primary.activate());
      expect(getThreadMastery()).toBe(THREAD_OPENING);
      act(() => result.current.primary.activate());
    }
    expect(result.current.quiz.phase).toBe('results');
    expect(result.current.quiz.result?.mastery_after).toBe(0.51);
    expect(getThreadMastery()).toBe(0.51);
    act(() => result.current.restart());
    expect(getThreadMastery()).toBe(THREAD_OPENING);
    expect(result.current.quiz.phase).toBe('active');
  });
});

describe('the tutor and the answers', () => {
  it('shows the app’s own line for a course-material search', () => {
    expect(SEARCHING).toBe(tutorStepLabel('search_course_materials'));
  });

  it('answers what the app does when the AI is wrong, with no one-click flag', () => {
    expect(THREAD_FAQS[1]).toBe(AI_WRONG);
    expect(AI_WRONG.a).not.toMatch(/one click|corrects course/i);
    render(<Body onBeta={() => {}} />);
    expect(section('answers').textContent).not.toMatch(/Flag it in one click/);
  });

  it('never says it withholds every answer: the page’s own replay and quiz give one', () => {
    expect(THREAD_FAQS[0]).toBe(CHEATING);
    expect(CHEATING.a).toMatch(/homework/);
    render(<Body onBeta={() => {}} />);
    expect(section('answers').textContent).not.toMatch(/never hands you the answer/i);
  });

  it('says that course material can help classmates unless shared course context is off', () => {
    expect(THREAD_FAQS[3]).toBe(FILES);
    expect(FILES.a).toMatch(/shared course context off/);
    expect(FILES.a).not.toMatch(/used only to build/);
  });

  it('writes every apostrophe curly', () => {
    render(<Body onBeta={() => {}} />);
    expect(section('answers').textContent).not.toMatch(/\w'\w/);
  });
});

describe('motion', () => {
  it('enters on the loop’s chapters only: the index, the answers and the ending are simply there', () => {
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
    });
    try {
      render(<Body onBeta={() => {}} />);
      const state = (id: string) => section(id).querySelector<HTMLElement>('[data-enter]')?.dataset.enter;
      expect(['map', 'ask', 'check'].map(state)).toEqual(['armed', 'armed', 'armed']);
      expect(['also', 'answers', 'cta'].map(state)).toEqual([undefined, undefined, undefined]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
