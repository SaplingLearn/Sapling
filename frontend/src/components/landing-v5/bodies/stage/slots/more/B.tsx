'use client';

/**
 * "Everything else you study with", as tabs over one wide frame (slot
 * `more`, variant b; research_notes/Award components catalog 1.4 and 1.9):
 * a centred label and statement, a centred row of the tools' names, then one
 * frame the page's whole measure wide showing the selected tool's real screen
 * on the sample semester, three days before MA 242's Exam 2 (the stage's
 * Saturday): the calendar, a study guide, flashcards, grades. Under it, one
 * sentence on what changes for the student. While the frame is half in view
 * and the visitor has not touched it, it moves on every 6.5 s (b/useAutoplay);
 * any click, key or hover stops that for good. Under reduced motion it never
 * moves on its own.
 */
import { LandingSection } from '@/components/landing-v5/kit';
import type { SlotProps } from '../types';
import { ToolTabs } from './b/ToolTabs';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection
      id="more-tools"
      label="Also in Sapling"
      statement="Everything else you study with."
      layout="centred"
      testid="landing-tools"
    >
      <ToolTabs id="more-tools" />
    </LandingSection>
  );
}
