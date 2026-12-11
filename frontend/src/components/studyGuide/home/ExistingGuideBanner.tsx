"use client";
import type { GuideCard } from "@/lib/studyGuide/types";

import { newLecturesText } from "../shared/labels";
import { GuideGlyph } from "./GuideGlyphs";
import { readingSpot, spotText } from "./guideMatch";

/** "a Midterm 2 guide", "an Exam 3 guide", "a guide for the whole course". */
function guideName(guide: GuideCard): string {
  if (guide.scope_kind === "course" || !guide.scope_label.trim()) return "a guide for the whole course";
  const label = guide.scope_label.trim();
  return `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label} guide`;
}

/** The banner's sentence: which guide, and where it stands. */
export function existingGuideText(guide: GuideCard): string {
  const name = guideName(guide);
  const lectures = newLecturesText(guide.new_materials);
  const since = lectures ? ` ${lectures} since it was made.` : "";
  if (guide.status === "generating") return `You have ${name} that is not finished.${since}`;
  if (guide.status === "failed") return `You have ${name} that could not finish.${since}`;
  const where = spotText(readingSpot(guide));
  return `You have ${name}${where ? `, at ${where}` : ""}.${since}`;
}

/**
 * Over the New study guide form, when the chosen scope already has a guide:
 * what it is and where the student is in it, and Continue it, which opens it
 * in the reader (where an unfinished one carries on writing, a failed one
 * offers Retry, and new lectures offer Update).
 */
export function ExistingGuideBanner({ guide, onContinue }: { guide: GuideCard; onContinue: (guideId: string) => void }) {
  return (
    <div role="status" data-testid="guide-new-existing" className="flex items-center gap-3 rounded-md bg-info-soft px-3.5 py-3 text-text">
      <span className="flex text-info"><GuideGlyph name="guide" size={18} /></span>
      <span className="min-w-0 flex-1 text-md">{existingGuideText(guide)}</span>
      <button
        type="button"
        data-testid="guide-new-existing-continue"
        onClick={() => onContinue(guide.id)}
        className="inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-xs border-0 bg-transparent px-1 font-sans text-md font-semibold text-info underline-offset-2 hover:underline"
      >
        Continue it
      </button>
    </div>
  );
}
