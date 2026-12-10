"use client";

/**
 * Whether this visit runs the guided flow (flag `guided_onboarding`): setup
 * without the "Get to know Sapling" chapter (flow.ts).
 *
 * The flags arrive after the page does (useHiddenConnections), so a visit
 * starts as the classic flow. The two flows share every screen up to the
 * courses, and on those only the stepper's total differs (7 chapters or 6),
 * so the answer may still come in while the student is there. A visit that is
 * already past the courses without it stays classic to its end, as does a
 * draft resumed on an explainer screen: no screen is taken from under the
 * student, and the step they are on is never renumbered.
 */
import { useState } from "react";
import type { FlagMap } from "@/lib/flags";
import { inFlow, screenIndex } from "./flow";

const COURSES = screenIndex("courses");

/** `screen`: the draft's, which is the first screen until the account's own draft is in. */
export function useGuidedFlow(flags: FlagMap | null, userId: string, screen: number): boolean {
  const on = flags?.guided_onboarding === "on";
  // The account whose visit stays classic. Adjusted while rendering, as React
  // does for state that follows its inputs.
  const [classicFor, setClassicFor] = useState<string | null>(null);
  const pastShared = screen > COURSES && (!on || !inFlow(screen, true));
  if (pastShared && classicFor !== userId) setClassicFor(userId);
  return on && !pastShared && classicFor !== userId;
}
