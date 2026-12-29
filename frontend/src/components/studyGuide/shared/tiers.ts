/**
 * Mastery tier styling for study guides: the backend's four tiers mapped onto
 * the Study hub's status labels and colours, so a guide reads like the rest of
 * Study.
 */
import { SC, TC, stLabel, type Status } from "@/components/study/studyModel";
import type { Tier } from "@/lib/studyGuide/types";

const STATUS: Record<Tier, Status> = {
  mastered: "mastered",
  learning: "progress",
  struggling: "review",
  unexplored: "new",
};

/** A Study hub status as the guide tier it is drawn as. */
export const TIER: Record<Status, Tier> = {
  mastered: "mastered",
  progress: "learning",
  review: "struggling",
  new: "unexplored",
};

/** The one ladder's words (spec §13 A160; lib/levels.ts): "Proficient",
 *  "Developing", "Getting started" or "Not started". The backend cuts the
 *  tiers from the skill every screen shows; Mastered is the earned badge. */
export const tierLabel = (tier: Tier): string => stLabel(STATUS[tier], true);
/** Fill colour for squares, bars and rings. */
export const tierFill = (tier: Tier): string => TC[STATUS[tier]];
/** Text colour for a tier's label. */
export const tierText = (tier: Tier): string => SC[STATUS[tier]];
