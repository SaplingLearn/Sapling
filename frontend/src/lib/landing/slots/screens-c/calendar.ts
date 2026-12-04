/**
 * The calendar's Month view for the screens rail (variant c): the sample
 * semester's dates read off its syllabi (lib/landing/bodies/week/calendar,
 * the week body's own fixture), laid out by the calendar's own model
 * (calendar/v2/calendarModel `monthCells`) on the stage's Saturday, the day
 * the rest of the rail is read on. The view gets the whole month, as the
 * app draws it; the tile shows the two weeks Exam 2 sits in and crops the
 * rest, so the grid runs off its edges like a page.
 */
import { monthCells, monthLine, type DayCell } from '@/components/calendar/v2/calendarModel';
import { CALENDAR_ITEMS } from '@/lib/landing/bodies/week/calendar';
import { SATURDAY } from '@/lib/landing/bodies/week/week';

/** March 2027's six weeks from its first Monday, today the Saturday. */
export const MONTH_CELLS: DayCell[] = monthCells(SATURDAY, CALENDAR_ITEMS, SATURDAY);

/** The calendar's own line for the month ("5 due in March, 1 of them an
 *  exam"), for the tile's text alternative. */
export const MONTH_LINE = monthLine(SATURDAY, CALENDAR_ITEMS);
