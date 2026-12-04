/**
 * The 'more' slot's variant C keeps the page agreeing with itself: the
 * calendar's Exam 2 is the study guide's, eight days off on the stage's Map
 * Monday; the crop shows that week and the next; the flashcards and the
 * note are on the thread concept, the note's Eigenvalues where Grow left it.
 */
import { describe, expect, it } from 'vitest';
import { daysBetween, parseDay } from '@/components/calendar/v2/calendarModel';
import { tierFor } from '@/lib/graph/nodeStyle';
import { RECORDED_RUN, STAKE_DAYS } from '@/lib/landing/bodies/stage/story';
import { STAGE_GUIDE } from '@/lib/landing/bodies/stage/guide';
import { THREAD_CONCEPT, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { CALENDAR_TODAY, EXAM_DAY_ISO, EXAM_WEEKS } from './calendar';
import { DECK, DECK_AT, DECK_RATINGS, noteConcepts } from './study';

describe('the calendar crop', () => {
  it('dates Exam 2 on the guide’s due date, as many days off as the Map step says', () => {
    expect(EXAM_DAY_ISO).toBe(STAGE_GUIDE.due_date);
    expect(daysBetween(CALENDAR_TODAY, parseDay(EXAM_DAY_ISO))).toBe(STAKE_DAYS.map);
  });

  it('shows three weeks from today’s Monday, the exam in the second, read off a syllabus', () => {
    expect(EXAM_WEEKS).toHaveLength(21);
    expect(EXAM_WEEKS[0].today).toBe(true);
    expect(EXAM_WEEKS[0].day.getDay()).toBe(1);
    const exam = EXAM_WEEKS.findIndex((c) => c.items.some((i) => i.kind === 'Exam'));
    expect(Math.floor(exam / 7)).toBe(1);
    const item = EXAM_WEEKS[exam].items[0];
    expect(item.courseId).toBe(THREAD_COURSE_ID);
    for (const cell of EXAM_WEEKS) for (const i of cell.items) expect(i.raw).toMatchObject({ source: 'syllabus' });
  });
});

describe('the flashcard and note crops', () => {
  it('review the thread concept, the cards before the current one rated', () => {
    for (const card of DECK) expect(card.topic).toBe(THREAD_CONCEPT);
    expect(Object.keys(DECK_RATINGS).sort()).toEqual(DECK.slice(0, DECK_AT).map((c) => c.id).sort());
  });

  it('link the thread concept at the tier Grow left it', () => {
    const [first] = noteConcepts(THREAD_START_MASTERY);
    expect(first.name).toBe(THREAD_CONCEPT);
    expect(first.mastery).toBe(tierFor(RECORDED_RUN.after));
    expect(noteConcepts(0.9)[0].mastery).toBe('mastered');
  });
});
