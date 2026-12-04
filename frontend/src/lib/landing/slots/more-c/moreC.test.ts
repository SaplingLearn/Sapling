/**
 * The 'more' slot's variant C keeps the page agreeing with itself: the
 * calendar's today is the Saturday both guides are read on, its Exam 2 the
 * kit guide's (three days off, as that guide's chip says) and its Quiz 4 the
 * crop guide's; the crop shows that week and the next; the flashcards and
 * the note are on the thread concept, the note's Eigenvalues where Grow
 * left it.
 */
import { describe, expect, it } from 'vitest';
import { daysBetween, parseDay } from '@/components/calendar/v2/calendarModel';
import { tierFor } from '@/lib/graph/nodeStyle';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { STAGE_GUIDE, STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';
import { THREAD_CONCEPT, THREAD_COURSE_ID, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { CALENDAR_TODAY, EXAM_DAY_ISO, EXAM_WEEKS } from './calendar';
import { CROP_GUIDE, GUIDE_DAYS, GUIDE_READ_ON } from './guide';
import { DECK, DECK_AT, DECK_RATINGS, noteConcepts } from './study';

describe('the calendar crop', () => {
  it('is read on the guides’ Saturday: Exam 2 as many days off as the kit guide says, Quiz 4 the crop guide’s', () => {
    expect(CALENDAR_TODAY.getDay()).toBe(6);
    expect(daysBetween(CALENDAR_TODAY, STAGE_GUIDE_READ_ON)).toBe(0);
    expect(daysBetween(CALENDAR_TODAY, GUIDE_READ_ON)).toBe(0);
    expect(EXAM_DAY_ISO).toBe(STAGE_GUIDE.due_date);
    expect(daysBetween(CALENDAR_TODAY, parseDay(EXAM_DAY_ISO))).toBe(daysUntil(STAGE_GUIDE.due_date, STAGE_GUIDE_READ_ON));
    const quiz = EXAM_WEEKS.flatMap((c) => c.items).find((i) => i.kind === 'Quiz');
    expect(quiz?.iso).toBe(CROP_GUIDE.due_date);
    expect(daysUntil(CROP_GUIDE.due_date, GUIDE_READ_ON)).toBe(GUIDE_DAYS);
  });

  it('shows three weeks from today’s Monday, the exam in the second, read off a syllabus', () => {
    expect(EXAM_WEEKS).toHaveLength(21);
    expect(EXAM_WEEKS[0].day.getDay()).toBe(1);
    expect(EXAM_WEEKS.findIndex((c) => c.today)).toBe(5);
    const exam = EXAM_WEEKS.findIndex((c) => c.items.some((i) => i.kind === 'Exam'));
    expect(Math.floor(exam / 7)).toBe(1);
    const item = EXAM_WEEKS[exam].items[0];
    expect(item.courseId).toBe(THREAD_COURSE_ID);
    for (const cell of EXAM_WEEKS) for (const i of cell.items) expect(i.raw).toMatchObject({ source: 'syllabus' });
  });

  it('keeps every title short enough to read whole in a narrow cell', () => {
    for (const cell of EXAM_WEEKS) for (const i of cell.items) expect(i.title.length).toBeLessThanOrEqual(6);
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
