/**
 * The time-of-day greeting the Dashboard and the Tutor home open with, from
 * the BROWSER's clock (owner, 2026-12-07: past midnight both said "Good
 * morning"). Read it after mount, never during a server render: the server
 * runs in UTC, so its hour is the wrong one for most students.
 *
 * Morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59; from
 * 22:00 to 04:59 it says the student is up late instead of wishing them a
 * morning that has not started.
 */
export function greetingPrefix(d: Date): string {
  const h = d.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 22) return "Good evening";
  return "Up late";
}

/** "Good evening, Sam", or the prefix alone without a name. */
export function greeting(d: Date, name: string | null | undefined): string {
  const prefix = greetingPrefix(d);
  return name ? `${prefix}, ${name}` : prefix;
}
