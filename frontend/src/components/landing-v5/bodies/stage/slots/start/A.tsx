'use client';

/**
 * How it starts, variant a: the semester timeline. How Sapling runs across
 * a term, on one rule from Week 1 to finals (research_notes/Award
 * components catalog/section_components.md 1.8, rank 4: Structured's day
 * timeline, The Way's path, Grail's chapters). Five stops, in the order a
 * student meets them, each one real component on the sample semester
 * (lib/landing/slots/start-a), the stage's own MA 242 and its Exam 2:
 *
 *   Week 1   Syllabus in        the calendar, every date from three syllabi
 *   Week 3   The map fills in   the knowledge graph after three weeks
 *   Week 5   Weekly quizzes     the Study hub: readiness for Exam 2, the
 *                               quizzes that moved it
 *   Week 6   Exam 2’s guide     the guides home, the stage's guide first
 *   Week 15  Finals             the flashcard decks, the final in 3 days
 *
 * Words: one label, one statement, five names, a line for the picked stop.
 * The first stop is how it starts (the syllabus upload), picked at first;
 * nothing plays by itself. Wide, the stops are a tablist on the rule
 * (./a/Rule); narrow, a list down a standing rule, the picked one open in
 * flow (./a/Stack). One pick is shared, so a window crossing the breakpoint
 * keeps it.
 */
import { useCallback, useId, useState } from 'react';
import { LandingSection } from '../../../../kit';
import { Rule } from './a/Rule';
import { Stack } from './a/Stack';
import type { SlotProps } from '../types';

export function Variant(_props: SlotProps) {
  const baseId = useId().replace(/:/g, '');
  // `keyed`: the pick came from the arrow keys, so the frame cuts rather
  // than crossfades (a key pressed again and again is not kept waiting).
  const [pick, setPick] = useState({ active: 0, from: 0, keyed: false });
  const onPick = useCallback(
    (i: number, keyed = false) => setPick((p) => (p.active === i ? p : { active: i, from: p.active, keyed })),
    [],
  );
  return (
    <LandingSection
      id="term"
      label="Across the semester"
      statement="From the syllabus to the final."
      layout="text"
      testid="landing-term"
    >
      <Rule active={pick.active} from={pick.from} keyed={pick.keyed} onPick={onPick} baseId={baseId} className="max-lg:hidden" />
      <Stack active={pick.active} onPick={onPick} baseId={baseId} className="lg:hidden" />
    </LandingSection>
  );
}
