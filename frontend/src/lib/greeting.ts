/**
 * The greeting the Dashboard and the Tutor home open with (owner, 2026-12-07:
 * past midnight both said "Good morning"; "make it more interesting").
 *
 * From the BROWSER's clock: read it after mount, never in a server render
 * (the server runs in UTC). The part of the day picks a set of lines; a few
 * days have their own (Monday morning, Friday afternoon, the weekend). One
 * line is picked per set per calendar day, so a reload, or moving between
 * the Dashboard and the Tutor, shows the same one, and tomorrow brings
 * another. Every line reads well with or without a first name.
 */

/** A line, given the first name or nothing. */
type Line = (name: string | null) => string;

/** "Good morning, Sam" / "Good morning". */
const after = (lead: string): Line => (name) => (name ? `${lead}, ${name}` : lead);
/** "Still at it, Sam?" / "Still at it?". */
const asking = (lead: string): Line => (name) => (name ? `${lead}, ${name}?` : `${lead}?`);

export type DayPart = "early" | "morning" | "afternoon" | "evening" | "late";

/** 05–08 early, 08–12 morning, 12–17 afternoon, 17–22 evening, 22–05 late. */
export function dayPart(d: Date): DayPart {
  const h = d.getHours();
  if (h >= 5 && h < 8) return "early";
  if (h >= 8 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 22) return "evening";
  return "late";
}

export const LINES: Record<DayPart, readonly Line[]> = {
  early: [after("Early start"), after("Good morning"), after("Up with the sun")],
  morning: [after("Good morning"), after("Morning"), after("Ready when you are")],
  afternoon: [after("Good afternoon"), after("Afternoon"), after("Welcome back")],
  evening: [after("Good evening"), after("Evening"), asking("Winding down")],
  late: [after("Up late"), after("Night owl hours"), asking("Still at it"), after("Burning the midnight oil")],
};

/** The days with lines of their own, and the part of the day they cover. */
export const DAY_LINES: { day: number; parts: readonly DayPart[]; lines: readonly Line[] }[] = [
  { day: 1, parts: ["early", "morning"], lines: [after("Fresh week"), after("Happy Monday")] },
  { day: 5, parts: ["afternoon"], lines: [after("Almost the weekend"), after("Happy Friday")] },
  { day: 6, parts: ["morning", "afternoon"], lines: [after("Happy Saturday"), after("Weekend study session")] },
  { day: 0, parts: ["morning", "afternoon"], lines: [after("Happy Sunday"), after("Sunday session")] },
];

/** The lines on offer at `d`. */
export function linesAt(d: Date): readonly Line[] {
  const part = dayPart(d);
  const special = DAY_LINES.find((s) => s.day === d.getDay() && s.parts.includes(part));
  return special ? special.lines : LINES[part];
}

/** A small stable hash of the calendar day and the part of it: the same all day, another tomorrow. */
function daySeed(d: Date): number {
  const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${dayPart(d)}`;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(h, 31) + key.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The greeting at `d`, with the first name when there is one. */
export function greeting(d: Date, name: string | null | undefined): string {
  const lines = linesAt(d);
  return lines[daySeed(d) % lines.length](name || null);
}
