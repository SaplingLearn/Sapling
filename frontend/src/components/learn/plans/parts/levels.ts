// A skill level's fill and status, as the Study hub colours its concepts
// (study/studyModel.ts `TC`): the plan parts' squares, dots and key.
import type { SkillLevel } from "@/lib/levels";
import { TC, type Status } from "@/components/study/studyModel";

/** The Study hub's status for each level (lib/levels.ts LEVEL_TIER's order). */
export const LEVEL_STATUS: Record<SkillLevel, Status> = {
  profic: "mastered",
  develop: "progress",
  novice: "review",
  not_started: "new",
};

/** A level's fill colour (a state token). */
export const levelFill = (level: SkillLevel): string => TC[LEVEL_STATUS[level]];
