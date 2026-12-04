'use client';

/**
 * The workspace's two top rows, read as one band: over the graph, the
 * concepts that have a recorded session (the keyboard's and the finger's way
 * to pick one; a pointer can also click any concept on the graph); over the
 * panel, the app's own Toggle between the concept's tutor replay and its
 * quiz. Both take taps on a touch screen, where the frame is scroll-through.
 *
 * The chips pick one concept at a time, so they are a radio group: one tab
 * stop, arrows move the choice (as the quiz's own answer rows do).
 */
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Toggle } from '@/components/ui';
import { arrowStep, nextOptionIndex } from '@/components/quiz/question/questionView';
import { MASTERY_PALETTE, TIER_LABEL, tierFor } from '@/lib/graph/nodeStyle';
import { PLAY_CONCEPTS, type PlayConcept } from '@/lib/landing/bodies/play/concepts';
import { useMasteries } from '@/lib/landing/bodies/play/mastery';
import { cn } from '@/lib/cn';

export type PaneTab = 'tutor' | 'quiz';

/** Both bands share the grid's first row, so on a wide window they stay
 *  level: at least 64 px, and taller together if the chips ever wrap (a
 *  narrow column, a larger text size), never spilling over the graph. */
const BAND = 'pointer-events-auto flex min-h-16 flex-wrap items-center gap-2 border-b border-border bg-bg-panel px-5 py-2.5 max-sm:px-4';

/** The chip's id, so focus can be handed to it. */
export const chipId = (c: PlayConcept) => `landing-play-chip-${c.courseId}`;

export function ConceptChips({ selected, onPick, controls, className }: {
  selected: string;
  onPick: (id: string) => void;
  /** The id of the panel the chips drive. */
  controls: string;
  className?: string;
}) {
  const masteries = useMasteries();
  const ref = useRef<HTMLDivElement>(null);
  const checked = PLAY_CONCEPTS.findIndex((c) => c.id === selected);

  const onKey = (e: KeyboardEvent) => {
    const step = arrowStep(e.key);
    if (step === 0) return;
    // The arrows are this group's, never a page-level shortcut's too (React
    // listens on the document, so only an immediate stop reaches one there).
    e.preventDefault();
    e.nativeEvent.stopImmediatePropagation();
    const next = nextOptionIndex(checked < 0 ? null : checked, step, PLAY_CONCEPTS.length);
    onPick(PLAY_CONCEPTS[next].id);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    // A container: the course codes show only while the band itself has room
    // for all three chips with them (rem, so a larger text size counts too).
    <div ref={ref} role="radiogroup" aria-label="Concept" onKeyDown={onKey} className={cn(BAND, '@container max-sm:gap-1.5 max-sm:px-3', className)}>
      {PLAY_CONCEPTS.map((c, i) => {
        const on = i === checked;
        const tier = tierFor(masteries.get(c.id) ?? c.startMastery);
        return (
          <button
            key={c.id}
            id={chipId(c)}
            type="button"
            role="radio"
            aria-checked={on}
            aria-controls={controls}
            tabIndex={on || (checked < 0 && i === 0) ? 0 : -1}
            data-testid={`landing-play-concept-${c.courseId}`}
            onClick={() => onPick(c.id)}
            className={cn(
              'flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-md [@media(pointer:coarse)]:h-11',
              // A phone fits all three on one row.
              'max-sm:gap-1.5 max-sm:px-2.5 max-sm:text-sm max-[380px]:px-2',
              'motion-safe:[transition:background-color_var(--dur-fast)_var(--ease),border-color_var(--dur-fast)_var(--ease)]',
              on ? 'border-text-dim bg-bg font-semibold text-text' : 'border-border bg-transparent font-medium text-text-dim hover:text-text',
            )}
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full motion-safe:[transition:background-color_var(--dur-slow)_var(--ease-out)]"
              style={{ background: MASTERY_PALETTE[tier] }}
            />
            {c.name}{' '}
            <span className="font-normal text-text-dim @max-[34rem]:hidden">{c.courseCode}</span>
            <span className="sr-only">, {TIER_LABEL[tier]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function PaneBar({ recorded, tab, onTab, controls, className }: {
  /** The chosen concept's name, when it has a recorded session. */
  recorded: string | null;
  tab: PaneTab;
  onTab: (tab: PaneTab) => void;
  /** The id of the panel the toggle drives. */
  controls: string;
  className?: string;
}) {
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  // The app's Toggle takes no aria-controls of its own.
  useEffect(() => {
    ref.current?.querySelectorAll('[data-testid^="landing-play-tab-"]').forEach((b) => b.setAttribute('aria-controls', controls));
  });
  return (
    // The app's Toggle has no touch size of its own: 44 px on a coarse pointer.
    <div ref={ref} className={cn(BAND, 'justify-between lg:border-l [@media(pointer:coarse)]:[&_button]:min-h-11', className)}>
      {recorded ? (
        <>
          <span id={labelId} className="sr-only">{recorded}: tutor or quiz</span>
          <Toggle
            labelledBy={labelId}
            testid="landing-play-tab"
            value={tab}
            onChange={onTab}
            options={[
              { value: 'tutor', label: 'Tutor' },
              { value: 'quiz', label: 'Quiz' },
            ]}
          />
        </>
      ) : (
        <p className="m-0 text-md text-text-dim">No recorded session</p>
      )}
    </div>
  );
}
