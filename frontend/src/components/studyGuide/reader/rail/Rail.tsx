"use client";
import { dueDateText } from "@/components/studyGuide/shared/dates";

import { useReader, useWriting } from "../ReaderContext";
import { readCount, type SectionPhase } from "../readerModel";
import { AskBox } from "./AskBox";
import { Outline } from "./Outline";
import { ProgressRing } from "./ProgressRing";
import s from "./rail.module.css";
import { StaleBanner, UpdatedNotice } from "./StaleBanner";

/** The column beside the guide: progress, freshness, the outline and the ask box. */
export function Rail({
  phases,
  days,
  updated,
  onToggleRead,
  onUpdate,
}: {
  phases: Record<string, SectionPhase>;
  /** Days to the due date, or null with none ahead. */
  days: number | null;
  /** An Update finished during this visit. */
  updated: boolean;
  onToggleRead: (sectionId: string) => void;
  onUpdate: () => void;
}) {
  const { guide, generating, embedded } = useReader();
  const writing = useWriting();
  return (
    <aside aria-label="Guide details" className={embedded ? `${s.rail} ${s.railEmbedded}` : s.rail}>
      <ProgressRing
        read={readCount(guide)}
        total={guide.content.sections.length}
        scopeLabel={guide.scope_label}
        dueLabel={dueDateText(guide.due_date)}
        days={days}
      />
      {guide.new_materials > 0 && <StaleBanner count={guide.new_materials} busy={writing} onUpdate={onUpdate} />}
      {guide.new_materials === 0 && updated && <UpdatedNotice />}
      <Outline guide={guide} phases={phases} generating={generating} onToggleRead={onToggleRead} />
      {/* In the Tutor the chat beside it is where to ask. */}
      {!embedded && <AskBox />}
      <p className={s.note}>
        Written by AI from your course materials. Check anything that looks off against the cited source.
      </p>
    </aside>
  );
}
