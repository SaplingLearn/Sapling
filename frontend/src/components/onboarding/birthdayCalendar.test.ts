import { describe, expect, it } from 'vitest';
import {
  OPENING_AGE, addDays, addMonths, clampDay, compareDays, dayOf, firstDay, formatDay, formatDayLong, keyMove,
  monthAhead, monthLength, monthWeeks, openingDay, readDob, sameDay, toDob, weekEdge, yearList,
  type Day,
} from './birthdayCalendar';

const TODAY: Day = { y: 2026, m: 11, d: 7 };
const day = (y: number, m: number, d: number): Day => ({ y, m, d });

describe('days and the stored date', () => {
  it('reads a Date as a local calendar day', () => {
    expect(dayOf(new Date(2026, 10, 7, 23, 59))).toEqual(TODAY);
  });

  it('stores a day without leading zeros', () => {
    expect(toDob(day(2004, 4, 2))).toEqual({ m: '4', d: '2', y: '2004' });
  });

  it('compares days', () => {
    expect(compareDays(day(2004, 4, 12), day(2004, 4, 13))).toBeLessThan(0);
    expect(compareDays(day(2005, 1, 1), day(2004, 12, 31))).toBeGreaterThan(0);
    expect(compareDays(day(2004, 4, 12), day(2004, 4, 12))).toBe(0);
    expect(sameDay(day(2004, 4, 12), day(2004, 4, 12))).toBe(true);
    expect(sameDay(day(2004, 4, 12), null)).toBe(false);
    expect(sameDay(null, null)).toBe(false);
  });

  it('reads a whole, real date that is on offer, and nothing else', () => {
    expect(readDob({ m: '4', d: '12', y: '2004' }, TODAY)).toEqual(day(2004, 4, 12));
    expect(readDob({ m: '11', d: '7', y: '2026' }, TODAY)).toEqual(TODAY);
    // Unfinished: "No, change it" leaves the month and day without their year.
    expect(readDob({ m: '1', d: '1', y: '' }, TODAY)).toBeNull();
    expect(readDob({ m: '', d: '', y: '' }, TODAY)).toBeNull();
    // Not a day: a draft from the typed fields could hold one.
    expect(readDob({ m: '4', d: '31', y: '2004' }, TODAY)).toBeNull();
    expect(readDob({ m: '2', d: '29', y: '2001' }, TODAY)).toBeNull();
    expect(readDob({ m: '13', d: '1', y: '2004' }, TODAY)).toBeNull();
    expect(readDob({ m: '4', d: 'x', y: '2004' }, TODAY)).toBeNull();
    // Off either end.
    expect(readDob({ m: '11', d: '8', y: '2026' }, TODAY)).toBeNull();
    expect(readDob({ m: '12', d: '31', y: '1925' }, TODAY)).toBeNull();
    expect(readDob({ m: '1', d: '1', y: '1926' }, TODAY)).toEqual(day(1926, 1, 1));
  });
});

describe('the days on offer', () => {
  it('start on 1 January a hundred years back and end today', () => {
    expect(firstDay(TODAY)).toEqual(day(1926, 1, 1));
    const years = yearList(TODAY);
    expect(years).toHaveLength(101);
    expect([years[0], years[1], years.at(-1)]).toEqual([2026, 2025, 1926]);
  });

  it('knows a month that is all ahead of today', () => {
    expect(monthAhead(2026, 12, TODAY)).toBe(true);
    expect(monthAhead(2026, 11, TODAY)).toBe(false);
    expect(monthAhead(2025, 12, TODAY)).toBe(false);
    expect(monthAhead(2027, 1, TODAY)).toBe(true);
  });

  it('has the days each month has', () => {
    expect(monthLength(2004, 2)).toBe(29);
    expect(monthLength(2001, 2)).toBe(28);
    expect(monthLength(2004, 4)).toBe(30);
  });

  it('clamps to a real day, not before the first and not after today', () => {
    expect(clampDay(day(2001, 2, 31), TODAY)).toEqual(day(2001, 2, 28));
    expect(clampDay(day(2004, 4, 0), TODAY)).toEqual(day(2004, 4, 1));
    expect(clampDay(day(2026, 12, 25), TODAY)).toEqual(TODAY);
    expect(clampDay(day(1925, 6, 1), TODAY)).toEqual(day(1926, 1, 1));
    expect(clampDay(day(2004, 4, 12), TODAY)).toEqual(day(2004, 4, 12));
  });
});

describe('where the calendar opens', () => {
  it('on the chosen date', () => {
    expect(openingDay({ m: '4', d: '12', y: '2004' }, '', TODAY)).toEqual(day(2004, 4, 12));
    // The chosen date wins over a year picked before it.
    expect(openingDay({ m: '4', d: '12', y: '2004' }, '2016', TODAY)).toEqual(day(2004, 4, 12));
  });

  it('eighteen years ago today when nothing is chosen', () => {
    expect(OPENING_AGE).toBe(18);
    expect(openingDay({ m: '', d: '', y: '' }, '', TODAY)).toEqual(day(2008, 11, 7));
    // 29 February has no day eighteen years back.
    expect(openingDay({ m: '', d: '', y: '' }, '', day(2028, 2, 29))).toEqual(day(2010, 2, 28));
  });

  it('after "No, change it": the month and day picked, in the year that went with them', () => {
    expect(openingDay({ m: '1', d: '1', y: '' }, '2016', TODAY)).toEqual(day(2016, 1, 1));
    // With no year to go on, the usual one.
    expect(openingDay({ m: '1', d: '1', y: '' }, '', TODAY)).toEqual(day(2008, 1, 1));
    // A year that is not on offer is no hint.
    expect(openingDay({ m: '1', d: '1', y: '' }, '2090', TODAY)).toEqual(day(2008, 1, 1));
    expect(openingDay({ m: '1', d: '1', y: '' }, 'soon', TODAY)).toEqual(day(2008, 1, 1));
  });

  it('never on a day that cannot be chosen', () => {
    expect(openingDay({ m: '12', d: '25', y: '' }, '2026', TODAY)).toEqual(TODAY);
    expect(openingDay({ m: '2', d: '31', y: '' }, '2001', TODAY)).toEqual(day(2001, 2, 28));
  });
});

describe('moving through the grid', () => {
  it('by days, across months and years', () => {
    expect(addDays(day(2004, 4, 30), 1, TODAY)).toEqual(day(2004, 5, 1));
    expect(addDays(day(2004, 1, 3), -7, TODAY)).toEqual(day(2003, 12, 27));
  });

  it('by months, keeping the day or taking the month\'s last', () => {
    expect(addMonths(day(2004, 4, 12), 1, TODAY)).toEqual(day(2004, 5, 12));
    expect(addMonths(day(2004, 1, 31), 1, TODAY)).toEqual(day(2004, 2, 29));
    expect(addMonths(day(2004, 1, 15), -1, TODAY)).toEqual(day(2003, 12, 15));
    expect(addMonths(day(2004, 2, 29), 12, TODAY)).toEqual(day(2005, 2, 28));
  });

  it('stops at today and at the first day', () => {
    expect(addDays(TODAY, 1, TODAY)).toEqual(TODAY);
    expect(addDays(day(2026, 11, 3), 7, TODAY)).toEqual(TODAY);
    expect(addMonths(day(2026, 10, 20), 1, TODAY)).toEqual(TODAY);
    expect(addDays(day(1926, 1, 1), -1, TODAY)).toEqual(day(1926, 1, 1));
    expect(addMonths(day(1926, 1, 20), -1, TODAY)).toEqual(day(1926, 1, 1));
  });

  it('to the ends of the week, inside the month', () => {
    // 12 April 2004 is a Monday.
    expect(weekEdge(day(2004, 4, 12), false, TODAY)).toEqual(day(2004, 4, 11));
    expect(weekEdge(day(2004, 4, 12), true, TODAY)).toEqual(day(2004, 4, 17));
    // 1 April 2004 is a Thursday: its Sunday is in March.
    expect(weekEdge(day(2004, 4, 1), false, TODAY)).toEqual(day(2004, 4, 1));
    expect(weekEdge(day(2004, 4, 29), true, TODAY)).toEqual(day(2004, 4, 30));
    // This week's Saturday hasn't happened yet.
    expect(weekEdge(day(2026, 11, 2), true, TODAY)).toEqual(TODAY);
  });

  it('maps the grid\'s keys', () => {
    const from = day(2004, 4, 12);
    const to = (key: string, shift = false) => keyMove(key, shift, from, TODAY);
    expect(to('ArrowLeft')).toEqual(day(2004, 4, 11));
    expect(to('ArrowRight')).toEqual(day(2004, 4, 13));
    expect(to('ArrowUp')).toEqual(day(2004, 4, 5));
    expect(to('ArrowDown')).toEqual(day(2004, 4, 19));
    expect(to('Home')).toEqual(day(2004, 4, 11));
    expect(to('End')).toEqual(day(2004, 4, 17));
    expect(to('PageUp')).toEqual(day(2004, 3, 12));
    expect(to('PageDown')).toEqual(day(2004, 5, 12));
    expect(to('PageUp', true)).toEqual(day(2003, 4, 12));
    expect(to('PageDown', true)).toEqual(day(2005, 4, 12));
    expect(to('Enter')).toBeNull();
    expect(to('a')).toBeNull();
    expect(to('toString')).toBeNull();
  });
});

describe('the month as the grid draws it', () => {
  it('is always six weeks of seven, Sunday first', () => {
    // April 2004 starts on a Thursday and has 30 days.
    const april = monthWeeks(2004, 4);
    expect(april).toHaveLength(6);
    expect(april.every(week => week.length === 7)).toBe(true);
    expect(april[0]).toEqual([null, null, null, null, 1, 2, 3]);
    expect(april[1]).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(april[4]).toEqual([25, 26, 27, 28, 29, 30, null]);
    expect(april[5]).toEqual([null, null, null, null, null, null, null]);
  });

  it('holds every day of the month once', () => {
    // February 2015 fills four weeks exactly; May 2004 runs into a sixth.
    for (const [y, m] of [[2015, 2], [2004, 5], [2004, 2], [2026, 11]] as const) {
      const days = monthWeeks(y, m).flat().filter(d => d !== null);
      expect(days).toEqual(Array.from({ length: monthLength(y, m) }, (_, i) => i + 1));
    }
    expect(monthWeeks(2015, 2)[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(monthWeeks(2004, 5)[5]).toEqual([30, 31, null, null, null, null, null]);
  });
});

describe('a date written out', () => {
  it('as the field shows it and as a day is read out', () => {
    expect(formatDay(day(2004, 4, 12))).toBe('April 12, 2004');
    expect(formatDayLong(day(2004, 4, 12))).toBe('Monday, April 12, 2004');
    expect(formatDayLong(day(2026, 11, 7))).toBe('Saturday, November 7, 2026');
  });
});
