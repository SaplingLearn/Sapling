'use client';

/**
 * One tool's pane: the kit's ProductFrame around the app's real component
 * for it, on the sample semester. Each pane's component is a chunk of its
 * own, fetched the first time the pane is asked for (or the list's row is
 * pointed at or focused: `preloadTool`), so a visitor who never opens Grades
 * never downloads the gradebook.
 *
 * The frame takes the component's own height (an open row is as tall as
 * its pane), with a floor while the chunk is on its way. `phone`: the
 * component's phone layout. `eager`: a pane the visitor picked mounts at
 * once (its row is hidden until it is drawn, so it could not be "near"),
 * so it can say it is ready before it is shown.
 *
 * Roles: a pane whose controls work here is operable (the flashcards, the
 * grade predictor); one whose controls would edit a student's own account
 * is one picture with a sentence for a screen reader (the guide, the
 * calendar, the library).
 */
import dynamic from 'next/dynamic';
import { useLayoutEffect, type ComponentType } from 'react';
import { ProductFrame } from '@/components/landing-v5/kit/ProductFrame';
import { growTarget, tierWord } from '@/lib/landing/bodies/stage/story';
import { CALENDAR_SUMMARY } from '@/lib/landing/slots/more-a/calendar';
import { CARDS_SUMMARY } from '@/lib/landing/slots/more-a/cards';
import { GRADES_SUMMARY } from '@/lib/landing/slots/more-a/grades';
import { LIBRARY_DOCS, PHONE_FILES, librarySummary } from '@/lib/landing/slots/more-a/library';
import { useThreadMastery } from '@/lib/landing/thread';
import type { ToolKey } from './tools';

export interface PaneProps {
  phone?: boolean;
  /** The pane holds focus (the flashcards listen for their keys then). */
  keys?: boolean;
  /** Called once the pane's component is drawn (its chunk has arrived), so
   *  the index can keep the old pane up until the new one has something in
   *  it. */
  onReady?: () => void;
}

/** A pane's component that says when it has been drawn. */
function readied(Pane: ComponentType<PaneProps>): ComponentType<PaneProps> {
  function Ready(props: PaneProps) {
    const { onReady } = props;
    useLayoutEffect(() => onReady?.(), [onReady]);
    return <Pane {...props} />;
  }
  return Ready;
}

const LOADERS: Record<ToolKey, () => Promise<ComponentType<PaneProps>>> = {
  guide: () => import('./GuidePane').then((m) => readied(m.GuidePane)),
  cards: () => import('./CardsPane').then((m) => readied(m.CardsPane as ComponentType<PaneProps>)),
  calendar: () => import('./CalendarPane').then((m) => readied(m.CalendarPane)),
  grades: () => import('./GradesPane').then((m) => readied(m.GradesPane)),
  library: () => import('./LibraryPane').then((m) => readied(m.LibraryPane)),
};

const PANES = Object.fromEntries(
  (Object.keys(LOADERS) as ToolKey[]).map((k) => [k, dynamic(LOADERS[k], { ssr: false, loading: () => null })]),
) as Record<ToolKey, ComponentType<PaneProps>>;

/** Fetch a pane's chunk ahead of its first showing. */
export const preloadTool = (key: ToolKey) => {
  void LOADERS[key]();
};

interface Meta {
  name: string;
  role: 'operable' | 'illustrative';
  /** The frame's floor before the component is in (phone, then wide): just
   *  under the drawn pane's height, so nothing below moves as it arrives. */
  floor: string;
}

const META: Record<ToolKey, Meta> = {
  guide: { name: 'Study guide', role: 'illustrative', floor: 'min-h-[860px] md:min-h-[550px]' },
  cards: { name: 'Flashcards', role: 'operable', floor: 'min-h-[520px] md:min-h-[540px]' },
  calendar: { name: 'Calendar', role: 'illustrative', floor: 'min-h-[620px] md:min-h-[540px]' },
  grades: { name: 'Grades', role: 'operable', floor: 'min-h-[530px] md:min-h-[510px]' },
  library: { name: 'Library', role: 'illustrative', floor: 'min-h-[560px] md:min-h-[580px]' },
};

/** The guide's sentence, with Eigenvalues where Grow left it. Its space is
 *  shared by mastery (lib/landing/planWeights), so it names no single
 *  concept as getting the most. */
const guideSummary = (store: number) =>
  'A study guide for MA 242’s Exam 2, three days away, written after Saturday’s quiz: its space bar gives the ' +
  `concepts not yet mastered, Eigenvalues (${tierWord(growTarget(store))}) among them, more room than the one ` +
  'already mastered, and it opens with three takeaways.';

/** Each pane's sentence for a screen reader; the library's names the
 *  files the pane shows (fewer on a phone). */
function summaryOf(tool: ToolKey, store: number, phone: boolean): string {
  switch (tool) {
    case 'guide':
      return guideSummary(store);
    case 'cards':
      return CARDS_SUMMARY;
    case 'calendar':
      return CALENDAR_SUMMARY;
    case 'grades':
      return GRADES_SUMMARY;
    case 'library':
      return librarySummary(phone ? PHONE_FILES : LIBRARY_DOCS.length);
  }
}

export function ToolPane({ tool, phone = false, keys = false, onReady, eager = false }: { tool: ToolKey; eager?: boolean } & PaneProps) {
  const store = useThreadMastery();
  const meta = META[tool];
  const Pane = PANES[tool];
  return (
    <ProductFrame
      name={meta.name}
      summary={summaryOf(tool, store, phone)}
      role={meta.role}
      touch={meta.role === 'operable' ? 'interactive' : 'scroll-through'}
      size="grow"
      reserve={meta.floor}
      eager={eager}
      testid={`landing-more-a-${tool}`}
    >
      {() => <Pane phone={phone} keys={keys} onReady={onReady} />}
    </ProductFrame>
  );
}
