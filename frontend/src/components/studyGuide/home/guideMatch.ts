/**
 * Which of the student's guides is the one made for a scope (an exam, an
 * assignment or the whole course), and how far the student has read it. One
 * rule for the Study Guides page's green block, the New study guide dialog's
 * "You have a ... guide" banner and the Study hub's Study guide tool.
 *
 * A guide names its scope by `scope_id`. Lists from a backend that does not
 * send it yet (and guides whose assessment has since gone) fall back to the
 * label, which is the scope's title when the guide is made.
 */
import type { GuideCard } from "@/lib/studyGuide/types";

import { sortGuides } from "./guidesModel";

/** What a guide can be for: an exam or assignment (its id), or the whole course (null). */
export interface GuideScopeTarget {
  id: string | null;
  title: string;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/** Whether a course-scope guide is on one topic (the Tutor makes those): its
 *  label is the topic, where a whole-course guide's is "Whole course". */
export function isTopicGuide(guide: Pick<GuideCard, "scope_kind" | "scope_label">): boolean {
  const label = nameKey(guide.scope_label);
  return guide.scope_kind === "course" && label !== "" && label !== "whole course";
}

/** Whether this guide of the course was made for the target. A guide on one
 *  topic is for no target: never the whole course's guide. */
export function isGuideFor(guide: GuideCard, courseId: string, target: GuideScopeTarget): boolean {
  if (guide.course_id !== courseId) return false;
  if (target.id === null) return guide.scope_kind === "course" && !isTopicGuide(guide);
  if (guide.scope_kind === "course") return false;
  if (guide.scope_id) return guide.scope_id === target.id;
  return nameKey(guide.scope_label) === nameKey(target.title);
}

/** The newest guide of the course made for the target; null when there is none. */
export function guideFor(guides: GuideCard[], courseId: string, target: GuideScopeTarget): GuideCard | null {
  return sortGuides(guides.filter(g => isGuideFor(g, courseId, target)), "recent")[0] ?? null;
}

/** Where the student is in a guide, from its section bars. */
export interface ReadingSpot {
  /** Sections marked read. */
  done: number;
  total: number;
  /** The first section not read yet (0-based); null when every one is. */
  next: number | null;
}

export function readingSpot(guide: Pick<GuideCard, "bars">): ReadingSpot {
  const total = guide.bars.length;
  const next = guide.bars.findIndex(bar => !bar.read);
  return {
    done: guide.bars.filter(bar => bar.read).length,
    total,
    next: next < 0 ? null : next,
  };
}

/** "section 2 of 3"; "" while the guide has no sections yet; "every section read" at the end. */
export function spotText(spot: ReadingSpot): string {
  if (spot.total === 0) return "";
  if (spot.next === null) return "every section read";
  return `section ${spot.next + 1} of ${spot.total}`;
}
