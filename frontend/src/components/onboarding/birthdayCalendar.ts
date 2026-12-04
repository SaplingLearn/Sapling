/**
 * The birthday calendar's dates: the days a month shows, the years on offer,
 * where the calendar opens, how the keys move through it and how a date is
 * written out. Pure; the control is BirthdayField.tsx and the age rules are
 * age.ts.
 *
 * A birthday is any day from 1 January `YEAR_SPAN` years back to today.
 */
import { YEAR_SPAN, daysInMonth } from "./age";
import { MONTHS } from "./flow";

/** A birthday as the draft keeps it: month and day without a leading zero, a
 * four-digit year, and "" for a part that is missing. */
export interface Dob {
  m: string;
  d: string;
  y: string;
}

/** A calendar day. `m` is 1 to 12. */
export interface Day {
  y: number;
  m: number;
  d: number;
}

/** The age the calendar opens at before a date is chosen: most new students
 * are in their first years of college. */
export const OPENING_AGE = 18;

/** The grid's columns, Sunday first: the two letters shown and the full name. */
export const WEEKDAYS: readonly (readonly [string, string])[] = [
  ["Su", "Sunday"], ["Mo", "Monday"], ["Tu", "Tuesday"], ["We", "Wednesday"],
  ["Th", "Thursday"], ["Fr", "Friday"], ["Sa", "Saturday"],
];

export function dayOf(date: Date): Day {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

function toDate(day: Day): Date {
  return new Date(day.y, day.m - 1, day.d);
}

export function toDob(day: Day): Dob {
  return { m: String(day.m), d: String(day.d), y: String(day.y) };
}

export function sameDay(a: Day | null, b: Day | null): boolean {
  return a !== null && b !== null && a.y === b.y && a.m === b.m && a.d === b.d;
}

/** Negative when `a` is the earlier day, 0 when they are the same day. */
export function compareDays(a: Day, b: Day): number {
  return a.y - b.y || a.m - b.m || a.d - b.d;
}

export function monthLength(y: number, m: number): number {
  return daysInMonth(String(m), String(y));
}

/** The earliest birthday on offer. */
export function firstDay(today: Day): Day {
  return { y: today.y - YEAR_SPAN, m: 1, d: 1 };
}

/** The years in the Year list, newest first. */
export function yearList(today: Day): number[] {
  return Array.from({ length: YEAR_SPAN + 1 }, (_, i) => today.y - i);
}

/** Whether a month of a year has no day that can be chosen: it is all after today. */
export function monthAhead(y: number, m: number, today: Day): boolean {
  return y > today.y || (y === today.y && m > today.m);
}

/** The nearest day that can be chosen: a real day of its month, not before
 * the first year and not after today. */
export function clampDay(day: Day, today: Day): Day {
  const real = { ...day, d: Math.min(Math.max(day.d, 1), monthLength(day.y, day.m)) };
  if (compareDays(real, today) > 0) return today;
  const first = firstDay(today);
  return compareDays(real, first) < 0 ? first : real;
}

/** The stored date as a day, or null while it is unfinished, not a real day
 * (31 April), or outside the days on offer. */
export function readDob(dob: Dob, today: Day): Day | null {
  const day = { y: Number(dob.y), m: Number(dob.m), d: Number(dob.d) };
  if (!Number.isInteger(day.y) || !Number.isInteger(day.m) || !Number.isInteger(day.d)) return null;
  if (day.m < 1 || day.m > 12 || day.d < 1) return null;
  return sameDay(clampDay(day, today), day) ? day : null;
}

/** A year or month as stored, when it is a whole number from `min` to `max`. */
function part(text: string, min: number, max: number): number | null {
  const n = Number(text);
  return text !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/**
 * The day the calendar opens on. A chosen date opens on itself. Otherwise it
 * opens `OPENING_AGE` years ago today, with whatever the stored date does
 * have put in: after "No, change it" that is the month and day picked, and
 * `yearHint` is the year that went with them.
 */
export function openingDay(dob: Dob, yearHint: string, today: Day): Day {
  const first = firstDay(today);
  const y = part(dob.y, first.y, today.y) ?? part(yearHint, first.y, today.y) ?? today.y - OPENING_AGE;
  const m = part(dob.m, 1, 12) ?? today.m;
  const d = part(dob.d, 1, 31) ?? today.d;
  return clampDay({ y, m, d }, today);
}

/** `days` days on from `day` (back when negative), kept to the days on offer. */
export function addDays(day: Day, days: number, today: Day): Day {
  return clampDay(dayOf(new Date(day.y, day.m - 1, day.d + days)), today);
}

/** The same day `months` months on (back when negative), or that month's last
 * day when it is shorter, kept to the days on offer. */
export function addMonths(day: Day, months: number, today: Day): Day {
  const first = new Date(day.y, day.m - 1 + months, 1);
  return clampDay({ y: first.getFullYear(), m: first.getMonth() + 1, d: day.d }, today);
}

/** The Sunday (`end` false) or Saturday (`end` true) of the day's week, kept
 * to its own month and to the days on offer. */
export function weekEdge(day: Day, end: boolean, today: Day): Day {
  const weekday = toDate(day).getDay();
  const d = end ? day.d + 6 - weekday : day.d - weekday;
  return clampDay({ ...day, d }, today);
}

type Step = (day: Day, today: Day, shift: boolean) => Day;

/** The grid's keys: arrows by day and week, Home and End to the week's ends,
 * PageUp and PageDown by month, and by year with Shift. */
const KEY_STEPS: Record<string, Step> = {
  ArrowLeft: (day, today) => addDays(day, -1, today),
  ArrowRight: (day, today) => addDays(day, 1, today),
  ArrowUp: (day, today) => addDays(day, -7, today),
  ArrowDown: (day, today) => addDays(day, 7, today),
  Home: (day, today) => weekEdge(day, false, today),
  End: (day, today) => weekEdge(day, true, today),
  PageUp: (day, today, shift) => addMonths(day, shift ? -12 : -1, today),
  PageDown: (day, today, shift) => addMonths(day, shift ? 12 : 1, today),
};

/** Where a key pressed on `day` moves to, or null when the key isn't one of the grid's. */
export function keyMove(key: string, shift: boolean, day: Day, today: Day): Day | null {
  return Object.hasOwn(KEY_STEPS, key) ? KEY_STEPS[key](day, today, shift) : null;
}

/**
 * The month as the grid draws it: six weeks of seven, Sunday first, each cell
 * the day of the month or null where the week belongs to another month. Six
 * always, so the calendar is one height whatever the month.
 */
export function monthWeeks(y: number, m: number): (number | null)[][] {
  const lead = new Date(y, m - 1, 1).getDay();
  const length = monthLength(y, m);
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, col) => {
      const d = week * 7 + col - lead + 1;
      return d >= 1 && d <= length ? d : null;
    }),
  );
}

/** "April 12, 2004": the date as the field shows it. */
export function formatDay(day: Day): string {
  return `${MONTHS[day.m - 1]} ${day.d}, ${day.y}`;
}

/** "Monday, April 12, 2004": the date as a day in the grid is read out. */
export function formatDayLong(day: Day): string {
  return `${WEEKDAYS[toDate(day).getDay()][1]}, ${formatDay(day)}`;
}
