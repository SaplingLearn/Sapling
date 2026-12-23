"use client";
import { Icon } from "@/components/Icon";
import { GoalDepthChips } from "@/components/studyGuide/shared/GoalDepthChips";
import { SpaceBar } from "@/components/studyGuide/shared/SpaceBar";
import { Chip } from "@/components/ui";
import { useFlag } from "@/context/FlagsContext";
import { handoffQuizCourseHref } from "@/lib/learningHandoffs";
import type { GuideDetail } from "@/lib/studyGuide/types";

import { GuideMenu } from "./GuideMenu";
import s from "./reader.module.css";
import { useReader, useWriting } from "./ReaderContext";
import { countdownLabel, sectionBars, sourcesLabel } from "./readerModel";

function GuideChips({ guide, days }: { guide: GuideDetail; days: number | null }) {
  const sources = guide.content.sources.length;
  return (
    <div className={s.chips}>
      <Chip variant="warn" icon={<Icon name="sparkle" size={11} />}>
        AI generated
      </Chip>
      <GoalDepthChips goal={guide.goal} depth={guide.depth} />
      {days !== null && <Chip variant="err">{countdownLabel(guide.scope_label, days)}</Chip>}
      {sources > 0 && <span className={s.chipNote}>{sourcesLabel(sources, guide.counts.minutes)}</span>}
    </div>
  );
}

/** The space bar and its heading (also drawn by the landing page). */
export function SpacePanel({ guide }: { guide: GuideDetail }) {
  const bars = sectionBars(guide.content, guide.read_sections);
  if (bars.length === 0) return null;
  return (
    <div className={s.space}>
      <div className={s.spaceHead}>
        <span className={s.spaceTitle}>How this guide spends its space</span>
        <span className={s.spaceNote}>
          {guide.use_history ? "More room where you are weakest" : "Every section gets the same room"}
        </span>
      </div>
      <SpaceBar bars={bars} legend />
    </div>
  );
}

/** The title and its menu, the deck, the chips, and the space bar. */
export function GuideHeader({
  guide,
  days,
  onSave,
  onRegenerate,
}: {
  guide: GuideDetail;
  /** Days to the due date, or null with none ahead. */
  days: number | null;
  onSave: () => void;
  onRegenerate: () => void;
}) {
  const { title, deck } = guide.content;
  const writing = useWriting();
  const { embedded } = useReader();
  // Hidden destinations are not offered (`hide_quiz`): a menu item that
  // bounces the student off the nav gate is worse than no item.
  const quizShown = useFlag("hide_quiz") !== "on";
  return (
    <header className={s.header}>
      <div className={s.titleRow}>
        {/* The top bar's "Study" is the page's h1. */}
        <h2 className={`h-serif ${s.title}`} data-testid="guide-title">
          {title}
        </h2>
        <GuideMenu
          saved={guide.saved_at !== null}
          busy={writing}
          canExport={!embedded}
          quizHref={
            quizShown
              ? handoffQuizCourseHref(guide.course_id, {
                  returnTo: `/study/guide/${guide.id}`,
                  start: true,
                })
              : null
          }
          onSave={onSave}
          onRegenerate={onRegenerate}
        />
      </div>
      {deck && <p className={s.deck}>{deck}</p>}
      <GuideChips guide={guide} days={days} />
      <SpacePanel guide={guide} />
    </header>
  );
}
