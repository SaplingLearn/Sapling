/**
 * The sample week the 'week' body tells, Monday to Sunday, and the dates the
 * real components on it are handed (the calendar's "today", the study
 * guide's countdown). Fixed, local calendar days: the page reads the same
 * whenever it is opened, on the server and in every time zone.
 *
 * Week 7 of the sample spring semester (it starts the week of 18 January,
 * as the sample enrolments do): Exam 2 in MA 242 is the Tuesday after it, a
 * week from Tuesday on Monday, three days away on Saturday.
 */

/** Local midnight of a calendar day (month is 1-based). */
const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);

/** The Monday of the semester's first week. */
export const TERM_START = day(2027, 1, 18);

export const MONDAY = day(2027, 3, 1);
export const SATURDAY = day(2027, 3, 6);
export const SUNDAY = day(2027, 3, 7);

/** Which week of the semester the page tells (1-based). */
export const TERM_WEEK = Math.round((MONDAY.getTime() - TERM_START.getTime()) / (7 * 86_400_000)) + 1;

/** MA 242's Exam 2: the Tuesday after the week. */
export const EXAM_DAY_ISO = '2027-03-09';
