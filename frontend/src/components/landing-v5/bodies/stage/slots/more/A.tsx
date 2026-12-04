'use client';

/**
 * "Everything else you study with." as an index and one live pane (the
 * catalog's rank 1: Bun's tool index, Obsidian's list beside one swapping
 * pane): one label, one statement, then the tools' names as one tab row
 * over one wide frame holding the chosen tool's real component on the
 * stage's own week: the study guide written after Saturday's quiz,
 * flashcards on Eigenvalues, October's calendar with Exam 2 three days out,
 * MA 242's grade and what Exam 2 can do to it, and the files it all came
 * from. Under the frame, the chosen tool's one line.
 *
 * The loop above is a column of steps beside a frame; this is a row of
 * names over a frame that runs the whole measure, so it reads as what else
 * the same week has in it, not as a second loop. One component at every
 * width (a/ToolTabs): on a phone the row scrolls sideways over the same
 * pane at the phone's own layouts. Nothing autoplays: the pane changes only
 * when the visitor picks a tool.
 */
import { LandingSection } from '../../../../kit';
import type { SlotProps } from '../types';
import { ToolTabs } from './a/ToolTabs';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection id="also" label="Also in Sapling" statement="Everything else you study with." layout="text" step="d3" testid="landing-more-a">
      <ToolTabs />
    </LandingSection>
  );
}
