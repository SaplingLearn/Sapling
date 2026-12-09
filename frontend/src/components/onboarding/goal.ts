/**
 * The daily study goal the guided onboarding asks for (flag
 * `guided_onboarding`), and what a goal comes to over a week. Saved after
 * setup as `user_settings.daily_goal_minutes` (PATCH /api/study/{id}/daily-goal),
 * the Study hub's Daily Goal.
 */

import { PRESETS } from "@/components/study/dailyGoalModel";
import type { FlagMap } from "@/lib/flags";
import { plural } from "@/lib/plural";

/**
 * Whether the guided flow asks for a daily goal. Only where the goal is kept
 * and shown: the Study hub's Daily Goal, which `hide_study` hides (its API
 * 404s then). Without it, the tour's place keeps the classic tour screen.
 */
export function asksGoal(guided: boolean, flags: FlagMap | null): boolean {
  return guided && flags !== null && flags.hide_study !== "on";
}

export interface GoalOption {
  minutes: number;
  label: string;
}

/** A word for each preset offered here; 90 is left to the Study hub. */
const WORDS: Record<number, string> = { 15: "Light", 30: "Steady", 45: "Serious", 60: "Intense" };

/** The Study hub's presets (DailyGoalCard calls anything else "custom"), up to an hour. */
export const GOAL_OPTIONS: readonly GoalOption[] = PRESETS
  .filter(minutes => minutes in WORDS)
  .map(minutes => ({ minutes, label: WORDS[minutes] }));

/** Rounded to the nearest 5 minutes, at least 5. */
function roundToFive(minutes: number): number {
  return Math.max(5, Math.round(minutes / 5) * 5);
}

/** "45 minutes", "1 hour", "3 hours 30 minutes": rounded to 5 minutes. */
export function formatWeekly(minutes: number): string {
  const total = roundToFive(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = h === 0 ? "" : plural(h, "hour");
  const mins = m === 0 ? "" : `${m} minutes`;
  return [hours, mins].filter(Boolean).join(" ");
}

/**
 * What a daily goal comes to over a week, said plainly: per course when there
 * are several, for the one course, or in all. Plain arithmetic only: nothing
 * here promises a result.
 */
export function weeklyLine(goalMinutes: number, courseCodes: readonly string[]): string {
  const weekly = goalMinutes * 7;
  if (courseCodes.length > 1) {
    return `That's about ${formatWeekly(weekly / courseCodes.length)} a week for each of your ${courseCodes.length} courses.`;
  }
  if (courseCodes.length === 1) {
    return `That's about ${formatWeekly(weekly)} a week on ${courseCodes[0]}.`;
  }
  return `That's about ${formatWeekly(weekly)} of study a week.`;
}
