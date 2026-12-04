'use client';

/**
 * "Everything else you study with." as an index and one live pane (the
 * catalog's rank 1: Bun's tool index, Obsidian's list beside one swapping
 * pane): one label, one statement, then the tools as a list on the left
 * (a name and one line each) and, on the right, one fixed frame holding the
 * chosen tool's real component on the stage's own week: the study guide
 * written after Saturday's quiz, flashcards on Eigenvalues, October's
 * calendar with Exam 2 three days out, MA 242's grade and what Exam 2 can
 * do to it, and the files it all came from.
 *
 * Wide windows get the tab list and the pane (a/ToolTabs); narrower ones
 * get a disclosure per tool, each opening its pane at the phone's own
 * layout (a/ToolDisclosures). The server and the first paint assume wide;
 * the frame is empty until it is near anyway (ProductFrame mounts lazily).
 * Nothing autoplays: a pane changes only when the visitor picks a tool.
 */
import { useSyncExternalStore } from 'react';
import { LandingSection } from '../../../../kit';
import type { SlotProps } from '../types';
import { ToolDisclosures } from './a/ToolDisclosures';
import { ToolTabs } from './a/ToolTabs';

/** The list and the pane side by side from here: narrower, the pane is too
 *  narrow for the month's pills and the guide's three takeaways. */
const WIDE = '(min-width: 1152px)';

const subscribe = (change: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener('change', change);
  return () => mq.removeEventListener('change', change);
};

function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true);
}

export function Variant(_props: SlotProps) {
  const wide = useWide();
  return (
    <LandingSection id="also" label="Also in Sapling" statement="Everything else you study with." layout="text" step="d3" testid="landing-more-a">
      {wide ? <ToolTabs /> : <ToolDisclosures />}
    </LandingSection>
  );
}
