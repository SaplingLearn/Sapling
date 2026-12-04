// @vitest-environment jsdom
/**
 * The 'week' body's own pieces: the ruler's links are the rows the page
 * tells and its one mark follows the day in view, every day's heading names
 * its day, and the calendar and the study guide are the app's own views on
 * the sample semester, with dates and tiers that agree with each other and
 * with the graph (the honesty rules: nothing on the page contradicts another
 * frame). Sunday pays off with the visitor's answers or a recorded week,
 * and the guide is written from Thursday's result.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { countdown } from '@/components/calendar/v2/calendarModel';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { paletteFor } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import { CALENDAR_AGENDA, CALENDAR_ITEMS, CALENDAR_TODAY } from '@/lib/landing/bodies/week/calendar';
import { guideFor, WEEK_GUIDE } from '@/lib/landing/bodies/week/guide';
import { isReplayingWeek, outcomeLine, RECORDED_WEEK, replayRecordedWeek, resetWeekOutcome, thursdayMastery } from '@/lib/landing/bodies/week/outcome';
import { EXAM_DAY_ISO, MONDAY, SATURDAY, TERM_WEEK } from '@/lib/landing/bodies/week/week';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { getThreadMastery, setThreadMastery, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { CalendarFrame } from './CalendarFrame';
import { Day } from './Day';
import { GuideFrame } from './GuideFrame';
import { SundayGraph } from './Sunday';
import { Week, WEEK, WeekRuler } from './WeekRule';

// The graph is the kit's (and its renderer needs a canvas): Sunday's own
// part is what it writes to the thread store.
vi.mock('../../kit', async (actual) => ({ ...(await actual<typeof import('../../kit')>()), GraphFrame: () => <div data-testid="graph" /> }));

afterEach(() => {
  cleanup();
  resetWeekOutcome();
  vi.unstubAllGlobals();
});

/** IntersectionObservers the test drives: `cross(id, where)` moves that
 *  row ('in': its top just past the ruler's line, 45% down; 'above': off
 *  the top; 'below': under the line) and reports it. */
function stubObserver() {
  const observers: { cb: IntersectionObserverCallback; els: Element[] }[] = [];
  class Stub {
    cb: IntersectionObserverCallback;
    els: Element[] = [];
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb;
      observers.push(this);
    }
    observe(el: Element) {
      this.els.push(el);
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('IntersectionObserver', Stub);
  // jsdom's window is 768 px tall: the line is at 346 px.
  const box = { in: { top: 300, bottom: 900 }, above: { top: -900, bottom: 200 }, below: { top: 700, bottom: 1600 } };
  const place = (el: Element, where: keyof typeof box) => {
    el.getBoundingClientRect = () => box[where] as DOMRect;
  };
  return {
    /** Every row starts below the band. */
    below: (els: Iterable<Element>) => {
      for (const el of els) place(el, 'below');
    },
    cross: (id: string, where: keyof typeof box) => {
      for (const o of observers) {
        const target = o.els.find((el) => el.id === id);
        if (!target) continue;
        place(target, where);
        const entry = { target, isIntersecting: where === 'in' };
        act(() => o.cb([entry as unknown as IntersectionObserverEntry], o as unknown as IntersectionObserver));
      }
    },
  };
}

describe('the week ruler', () => {
  it('sets the page’s scroll padding to the ruler’s bottom edge while the week is mounted', () => {
    const { unmount } = render(<Week>{null}</Week>);
    const root = document.documentElement.style;
    expect(root.getPropertyValue('scroll-padding-top')).toBe('var(--week-ruler-bottom)');
    expect(root.getPropertyValue('--week-ruler-bottom')).toBe('49px');
    unmount();
    expect(root.getPropertyValue('scroll-padding-top')).toBe('');
    expect(root.getPropertyValue('--week-ruler-bottom')).toBe('');
  });

  it('names all seven days and links only the five the page tells, to their rows', () => {
    render(<WeekRuler />);
    const nav = screen.getByRole('navigation', { name: 'The week' });
    expect(within(nav).getAllByRole('listitem')).toHaveLength(7);
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#week-monday', '#week-wednesday', '#week-thursday', '#week-saturday', '#week-sunday']);
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Monday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']);
  });

  it('marks the day in view, holds the last one below the week, and marks nothing above Monday', () => {
    const { below, cross } = stubObserver();
    const { getByTestId, container } = render(
      <Week>
        {WEEK.filter((d) => d.id).map((d) => (
          <section key={d.id} id={d.id} />
        ))}
      </Week>,
    );
    below(container.querySelectorAll('section'));
    const week = getByTestId('landing-week');
    const current = () => screen.queryAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'location').map((a) => a.textContent);
    expect(week.dataset.day).toBeUndefined();
    expect(current()).toEqual([]);

    cross('week-monday', 'in');
    expect(week.dataset.day).toBe('week-monday');
    expect(current()).toEqual(['Mon']);

    // Two rows past the line: the later one.
    cross('week-thursday', 'in');
    expect(week.dataset.day).toBe('week-thursday');
    expect(week.style.getPropertyValue('--day')).toBe('3');
    expect(current()).toEqual(['Thu']);

    // Past Sunday (the next section in the band, every row above it):
    // Sunday stays marked, even when Sunday itself was never reported.
    for (const id of ['week-wednesday', 'week-saturday', 'week-sunday']) document.getElementById(id)!.getBoundingClientRect = () => ({ top: -900, bottom: 200 }) as DOMRect;
    cross('week-monday', 'above');
    cross('week-thursday', 'above');
    expect(week.dataset.day).toBe('week-sunday');

    // Back above Monday: nothing.
    for (const d of WEEK) if (d.id) cross(d.id, 'below');
    expect(week.dataset.day).toBeUndefined();
    expect(current()).toEqual([]);
  });
});

describe('a day', () => {
  it('names its day in its heading, so heading navigation keeps the week', () => {
    render(
      <Day id="week-monday" day="Monday" statement="It starts with your syllabus." sentence="One sentence." side="right">
        <div />
      </Day>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Monday: It starts with your syllabus.' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Monday: It starts with your syllabus.' })).toBeTruthy();
  });
});

describe('the stake', () => {
  it('is week 7 of the semester, with Exam 2 the Tuesday after it', () => {
    expect(TERM_WEEK).toBe(7);
    expect(MONDAY.getDay()).toBe(1);
    expect(daysUntil(EXAM_DAY_ISO, MONDAY)).toBe(8);
  });
});

describe('Monday’s calendar', () => {
  it('is the Monday the week starts on, with Exam 2 next week: the same exam the guide is for', () => {
    expect(CALENDAR_TODAY).toEqual(MONDAY);
    expect(CALENDAR_AGENDA.earlier).toEqual([]);
    const next = CALENDAR_AGENDA.groups.find((g) => g.key === 'next');
    const exam = next?.items.find((i) => i.kind === 'Exam');
    expect(exam?.title).toBe(WEEK_GUIDE.scope_label);
    expect(exam?.iso).toBe(WEEK_GUIDE.due_date);
    expect(countdown(exam!.day, CALENDAR_TODAY)).toBe('In 8 days');
  });

  it('colours every date in its course’s graph colour', () => {
    for (const item of CALENDAR_ITEMS) expect(item.color).toBe(paletteFor(item.courseId!));
  });

  it('renders the app’s Agenda view as one image, nothing inside it pressable, and no Earlier fold', async () => {
    render(<CalendarFrame />);
    const frame = screen.getByRole('img', { name: 'Calendar' });
    await waitFor(() => expect(frame.querySelector('[data-testid="calendar-agenda"]')).toBeTruthy());
    expect(frame.querySelector('[inert]')).toBeTruthy();
    expect(frame.querySelector('[data-testid="calendar-earlier"]')).toBeNull();
  });
});

describe('Saturday’s study guide', () => {
  it('is for an exam three days after the Saturday, in the reader’s own header', async () => {
    expect(daysUntil(WEEK_GUIDE.due_date, SATURDAY)).toBe(3);
    render(<GuideFrame />);
    const frame = screen.getByRole('img', { name: 'Study guide' });
    expect(await within(frame).findByText('Exam 2 in 3 days')).toBeTruthy();
  });

  it('draws each section’s concept in the tier the graph opens it in, with the most room for the weakest', () => {
    const ma242 = SAMPLE_GRAPH.nodes.filter((n) => n.course_id === THREAD_COURSE_ID && !n.is_subject_root);
    for (const section of WEEK_GUIDE.content.sections) {
      const node = ma242.find((n) => n.name === section.concept);
      expect(node, section.concept ?? section.id).toBeTruthy();
      expect(section.tier).toBe(tierFor(node!.mastery_score));
    }
    const widest = [...WEEK_GUIDE.content.sections].sort((a, b) => b.weight - a.weight)[0];
    expect(widest.concept).toBe('Eigenvalues');
  });

  it('renders only what its window shows: the header, the takeaways and the first section', async () => {
    render(<GuideFrame />);
    const frame = screen.getByRole('img', { name: 'Study guide' });
    await within(frame).findByText('Exam 2 in 3 days');
    expect(frame.querySelector('#guide-section-eigenvalues')).toBeTruthy();
    expect(frame.querySelector('#guide-section-determinants')).toBeNull();
  });

  it('is written from Thursday’s result: the visitor’s answers, or the week’s start while a recording stands in', async () => {
    setThreadMastery(0.9);
    render(<GuideFrame />);
    const frame = screen.getByRole('img', { name: 'Study guide' });
    await within(frame).findByText('Exam 2 in 3 days');
    const bar = () => frame.querySelector('[data-testid="guide-space-bar"] [role="img"]')?.getAttribute('aria-label');
    expect(bar()).toContain('Eigenvalues: the directions a matrix only stretches 38%, Mastered');
    act(() => resetWeekOutcome());
    act(() => void replayRecordedWeek());
    expect(bar()).toContain('Eigenvalues: the directions a matrix only stretches 38%, Struggling');
    expect(guideFor('learning').content.sections.find((s) => s.concept === 'Eigenvalues')?.weight).toBe(38);
  });
});

describe('Sunday', () => {
  it('replays a recorded week, by the quiz’s own steps: 31% to 56%, struggling to learning', () => {
    expect(RECORDED_WEEK).toEqual({ before: THREAD_START_MASTERY, after: 0.56 });
    expect(tierFor(RECORDED_WEEK.before)).toBe('struggling');
    expect(tierFor(RECORDED_WEEK.after)).toBe('learning');
  });

  it('writes the recording only over an untouched week, labels it, and drops it at the next answer', () => {
    expect(outcomeLine(getThreadMastery())).toBe('Eigenvalues is still struggling, at 31%.');
    expect(replayRecordedWeek()).toBe(true);
    expect(getThreadMastery()).toBe(0.56);
    expect(thursdayMastery(getThreadMastery())).toBe(THREAD_START_MASTERY);
    expect(outcomeLine(getThreadMastery())).toBe('Eigenvalues: struggling to learning, 31% to 56%, replayed from a recorded week.');
    // An answer (from Thursday's 31%) replaces it, even one that lands on 56% later.
    setThreadMastery(0.46);
    expect(isReplayingWeek()).toBe(false);
    setThreadMastery(0.56);
    expect(outcomeLine(getThreadMastery())).toBe('Eigenvalues: struggling to learning, 31% to 56%, from your answers.');
    expect(replayRecordedWeek()).toBe(false);
    setThreadMastery(0.26);
    expect(outcomeLine(getThreadMastery())).toBe('Eigenvalues: still struggling, 31% to 26%, from your answers.');
  });

  it('waits for Thursday’s quiz to open on the week’s start before writing the recording', async () => {
    const quiz = document.createElement('div');
    quiz.dataset.testid = 'landing-quiz';
    document.body.append(quiz);
    render(<SundayGraph />);
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
    const primary = document.createElement('button');
    primary.dataset.testid = 'landing-quiz-primary';
    await act(async () => quiz.append(primary));
    await waitFor(() => expect(getThreadMastery()).toBe(RECORDED_WEEK.after));
    expect(isReplayingWeek()).toBe(true);
    quiz.remove();
  });
});
