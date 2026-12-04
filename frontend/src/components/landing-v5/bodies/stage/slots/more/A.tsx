'use client';

/**
 * "Everything else you study with." as an expanding index: one label, one
 * statement, then the five tools as full-width rows in display type, each
 * with its one line, and the chosen row opened in place onto its live pane,
 * the app's real component on the stage's own week: the study guide written
 * after Saturday's quiz, flashcards on Eigenvalues, October's calendar with
 * Exam 2 three days out, MA 242's grade and what Exam 2 can do to it, and
 * the files it all came from.
 *
 * The loop above is a column of steps beside a frame; this is a list read
 * top to bottom whose open row holds its frame, so it reads as an index of
 * what else the same week has in it, not a second loop or a tab row. One
 * component at every width (a/ToolIndex); on a phone the rows stack the
 * line under the name and the panes take the phone's own layouts. Nothing
 * autoplays: a row opens only when the visitor opens it.
 */
import { LandingSection } from '../../../../kit';
import type { SlotProps } from '../types';
import { ToolIndex } from './a/ToolIndex';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection id="also" label="Also in Sapling" statement="Everything else you study with." layout="text" step="d3" testid="landing-more-a">
      <ToolIndex />
    </LandingSection>
  );
}
