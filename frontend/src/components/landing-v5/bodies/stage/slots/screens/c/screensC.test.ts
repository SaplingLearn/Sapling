import { describe, expect, it } from 'vitest';
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import { MONTH_CELLS } from '@/lib/landing/slots/screens-c/calendar';
import { examDeck } from '@/lib/landing/slots/screens-c/flashcards';
import { GRADE_CATEGORIES, GRADED_ASSIGNMENTS, GRADE_SUMMARY } from '@/lib/landing/slots/screens-c/grades';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { EXAM_2_CONCEPTS, examReadiness } from '@/lib/landing/slots/screens-c/study';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { keyTarget, nearestIndex, stepIndex } from './railMath';
import { TILES } from './tiles';

describe('the rail’s arithmetic', () => {
  const starts = [0, 716, 1108, 1824, 1824];

  it('finds the tile nearest a scroll position', () => {
    expect(nearestIndex(starts, 0)).toBe(0);
    expect(nearestIndex(starts, 900)).toBe(1);
    expect(nearestIndex(starts, 1700)).toBe(3);
  });

  it('pages one tile at a time and stops at the ends', () => {
    expect(stepIndex(starts, 0, 1)).toBe(1);
    expect(stepIndex(starts, 716, 1)).toBe(2);
    expect(stepIndex(starts, 1824, 1)).toBe(4);
    expect(stepIndex(starts, 1824, -1)).toBe(2);
    expect(stepIndex(starts, 0, -1)).toBe(0);
    // Part way between two tiles: on goes to the next, back to the one passed.
    expect(stepIndex(starts, 900, 1)).toBe(2);
    expect(stepIndex(starts, 900, -1)).toBe(1);
  });

  it('moves focus with the arrows, Home and End, never past an end', () => {
    expect(keyTarget('ArrowRight', 0, 5)).toBe(1);
    expect(keyTarget('ArrowLeft', 3, 5)).toBe(2);
    expect(keyTarget('Home', 3, 5)).toBe(0);
    expect(keyTarget('End', 1, 5)).toBe(4);
    expect(keyTarget('ArrowRight', 4, 5)).toBeNull();
    expect(keyTarget('ArrowLeft', 0, 5)).toBeNull();
    expect(keyTarget('Enter', 2, 5)).toBeNull();
  });
});

describe('the tiles', () => {
  it('alternate wide and narrow, and each caption leads with its page', () => {
    expect(TILES.map((t) => t.size)).toEqual(['wide', 'narrow', 'wide', 'narrow', 'wide']);
    for (const t of TILES) expect(t.lead).toMatch(/^[A-Z][a-z]+\.$/);
  });
});

describe('the rail’s fixtures', () => {
  it('reads Exam 2’s readiness by the hub’s own rule, the quiz’s change the week’s only one', () => {
    // Until the visitor has a result, the recording's Saturday: Eigenvalues
    // at 61%, (78 + 60 + 50 + 61 + 0) / 5 = 50%, and +30 points on one of
    // five concepts this week.
    const recorded = examReadiness(THREAD_START_MASTERY);
    expect(recorded.label).toBe('Ready for Exam 2');
    expect(recorded.note).toBeNull();
    expect(recorded.concepts.map((c) => c.name).sort()).toEqual([...EXAM_2_CONCEPTS].sort());
    expect(recorded.concepts.find((c) => c.name === 'Eigenvalues')?.m).toBe(Math.round(RECORDED_RUN.after * 100));
    expect(recorded.ready).toEqual({ pct: 50, trend: 6 });
    // A visitor's quiz that lowered it: the figure and the trend follow it.
    const slipped = examReadiness(0.2);
    expect(slipped.ready.pct).toBe(42);
    expect(slipped.ready.trend).toBe(-2);
  });

  it('dates Exam 2 on the Tuesday of March’s second week', () => {
    expect(MONTH_CELLS).toHaveLength(42);
    expect(MONTH_CELLS[0].iso).toBe('2027-03-01');
    const exam = MONTH_CELLS.find((c) => c.iso === '2027-03-09');
    expect(exam?.items.map((i) => i.title)).toEqual(['Exam 2']);
    expect(MONTH_CELLS.find((c) => c.today)?.iso).toBe('2027-03-06');
  });

  it('draws six of MA 242’s files with their course, type and pages', () => {
    expect(LIBRARY_VIEWS).toHaveLength(6);
    expect(LIBRARY_VIEWS[0].view.cardMeta).toBe('MA 242 · Lecture Notes · 18 pages');
  });

  it('gives the Exam 2 set the countdown the home would', () => {
    const deck = examDeck(THREAD_START_MASTERY);
    expect(deck.fact).toEqual({ text: 'Exam in 3 days', urgent: true });
    expect(deck.meta).toBe('5 concepts · 22 cards · 7 due');
    expect(deck.mastery.total).toBe(5);
  });

  it('projects MA 242’s grade as the tile’s description says', () => {
    const p = projectGrade([...GRADE_CATEGORIES], [...GRADED_ASSIGNMENTS]);
    expect(p?.current.toFixed(1)).toBe('87.3');
    expect(p?.floor.toFixed(1)).toBe('29.3');
    expect(p?.ceiling.toFixed(1)).toBe('96.0');
    const summary = TILES.find((t) => t.key === 'grades')?.summary ?? '';
    expect(summary).toContain('87.3 percent');
    expect(summary).toContain('29.3 percent');
    // The phone's course card says the same: 87.3, B+ (87 to 90 on the
    // default scale), 6 of 13 graded.
    expect(GRADE_SUMMARY).toMatchObject({ percent: 87.3, letter: 'B+', graded_count: 6, total_count: 13 });
    expect(summary).toContain('6 of 13');
  });
});
