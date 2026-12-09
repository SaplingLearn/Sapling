"use client";

/**
 * The guided flow's own screens (flag `guided_onboarding`), in the places of
 * the "Get to know Sapling" tour (flow.ts GUIDED_CHAPTERS): the daily goal and
 * the plan.
 */
import React from "react";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import type { FlagMap } from "@/lib/flags";
import type { OnboardingCourse } from "@/lib/api";
import { GOAL_OPTIONS, weeklyLine } from "./goal";
import { PANEL, Screen, ScreenBody, ScreenHead } from "./ScreenHead";

/** One choice row: the whole row is the label of its radio. */
export const OPTION = cn(
  PANEL,
  "group flex w-full cursor-pointer items-center gap-3 rounded-md px-4 py-3.5 text-left",
  "transition-[border-color,background-color,box-shadow] duration-150 ease-out",
  "hover:border-border-strong has-[:checked]:border-accent has-[:checked]:bg-accent-soft",
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
);

export function GoalScreen({ goal, courseCodes, onGoal }: {
  goal: number;
  /** The courses chosen (none when they are for later): what the week is split across. */
  courseCodes: readonly string[];
  onGoal: (minutes: number) => void;
}) {
  return (
    <Screen roomy>
      <ScreenHead title="What's your daily study goal?" />
      <ScreenBody className="max-w-105">
        <fieldset className="m-0 flex w-full flex-col gap-2.5 border-0 p-0">
          <legend className="sr-only">Daily study goal</legend>
          {GOAL_OPTIONS.map(o => (
            <label key={o.minutes} className={OPTION} data-testid={`onboarding-goal-${o.minutes}`}>
              <input
                type="radio"
                name="onboarding-goal"
                className="sr-only"
                value={o.minutes}
                checked={goal === o.minutes}
                onChange={() => onGoal(o.minutes)}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-5 flex-none items-center justify-center rounded-full border-2 border-border-strong",
                  "group-has-[:checked]:border-accent group-has-[:checked]:bg-accent",
                )}
              >
                <span className="size-2 rounded-full bg-accent-fg opacity-0 group-has-[:checked]:opacity-100" />
              </span>
              <span className="flex-1 text-base font-semibold text-text">{o.minutes} minutes a day</span>
              <span className="text-sm text-text-dim">{o.label}</span>
            </label>
          ))}
        </fieldset>
        {/* What the choice comes to, said as it is made: plain arithmetic, no
            promise. Its line is held open before the pick, so choosing one
            does not move the screen. */}
        <p
          className="m-0 text-center text-sm leading-normal text-balance text-text-muted [text-shadow:var(--ob-halo)]"
          role="status"
          data-testid="onboarding-goal-note"
        >
          <span className="block min-h-lh">{goal > 0 && `${weeklyLine(goal, courseCodes)} `}</span>
          You can change it any time in Study.
        </p>
      </ScreenBody>
    </Screen>
  );
}

interface PlanRow {
  key: string;
  icon: string;
  title: string;
  body: string;
  /** The nav flag (#620) that hides the feature; with it on, the row is left out. */
  flag?: string;
}

/** "CS 111", "CS 111 and MA 123", "CS 111, MA 123 and 2 more". */
export function coursesPhrase(courses: readonly OnboardingCourse[]): string {
  const codes = courses.map(c => c.course_code);
  if (codes.length <= 2) return codes.join(" and ");
  return `${codes.slice(0, 2).join(", ")} and ${codes.length - 2} more`;
}

export function planRows(courses: readonly OnboardingCourse[], flags: FlagMap | null): PlanRow[] {
  const where = courses.length ? coursesPhrase(courses) : "your courses";
  const rows: PlanRow[] = [
    {
      key: "map", icon: "library", flag: "hide_library",
      title: `Map every concept in ${where}`,
      body: "Add a syllabus, slides or notes. Sapling finds the concepts and links them.",
    },
    {
      key: "tutor", icon: "clover", flag: "hide_tutor",
      title: "Practice with a tutor that knows your course",
      body: "It asks, you answer, and it comes back to what you missed.",
    },
    {
      key: "study", icon: "study", flag: "hide_study",
      title: "Review before you forget",
      body: "Quizzes and flashcards come back when they're due.",
    },
    {
      key: "calendar", icon: "calendar", flag: "hide_calendar",
      title: "Keep every deadline in view",
      body: "Bring the dates from your syllabus into one calendar.",
    },
  ];
  // Until the flags are in, every flagged row is left out, as the Connect options are.
  return rows.filter(r => !r.flag || (flags !== null && flags[r.flag] !== "on")).slice(0, 3);
}

export function PlanScreen({ courses, flags }: { courses: readonly OnboardingCourse[]; flags: FlagMap | null }) {
  const rows = planRows(courses, flags);
  return (
    <Screen roomy>
      <ScreenHead title="Here's your plan" />
      <ScreenBody className="max-w-125">
        <ul className="m-0 flex w-full list-none flex-col gap-2.5 p-0" data-testid="onboarding-plan">
          {rows.map(r => (
            <li key={r.key} className={cn(PANEL, "flex items-start gap-3.5 rounded-md px-4 py-3.5")}>
              <span
                aria-hidden="true"
                className="mt-0.5 flex size-9 flex-none items-center justify-center rounded-full bg-accent-soft text-sap-600"
              >
                <Icon name={r.icon} size={18} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-base font-semibold leading-snug text-text">{r.title}</span>
                <span className="text-sm leading-snug text-text-dim">{r.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </ScreenBody>
    </Screen>
  );
}
