'use client';

/**
 * "Same week, four more tools.": the rest of the app after the study loop,
 * as tabs over one wide frame (slot `more`, variant b; research_notes/Award
 * components catalog 1.4 and 1.9, after Kagi's and Linear's centred feature
 * tabs): a centred label and
 * statement, a centred row of the tools' names, then one frame the page's
 * whole measure wide showing the selected tool's real screen on the sample
 * semester, on the stage's Saturday (Grow's day, the day the study guide is
 * read), three days before MA 242's Exam 2: the calendar, a study guide,
 * flashcards, grades. Under it, one sentence on what changes for the student.
 *
 * While the frame is half in view and the visitor has not touched it, it
 * moves on every 6.5 s, the selected tab's hairline filling as it goes, once
 * round and back to the calendar (b/useAutoplay); any click, key, focus or
 * mouse movement over the frame stops that for good, and the round button
 * stops or restarts it. Under reduced motion it never moves on its own and
 * each screen is shown still. On a phone the tabs are one
 * segmented control, the frame runs the screen's width, and a sideways swipe
 * across it moves to the next tool (b/ToolTabs).
 */
import { LandingSection } from '@/components/landing-v5/kit';
import type { SlotProps } from '../types';
import { ToolTabs } from './b/ToolTabs';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection
      id="more-tools"
      label="Also in Sapling"
      statement="Same week, four more tools."
      layout="centred"
      testid="landing-tools"
    >
      <ToolTabs id="more-tools" />
    </LandingSection>
  );
}
