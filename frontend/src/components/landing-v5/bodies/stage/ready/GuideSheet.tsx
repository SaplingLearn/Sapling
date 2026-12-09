'use client';

/**
 * The Exam 2 study guide as its page: one column, its four sections in the
 * guide's order, each as tall as the room the app's planner gives it
 * (lib/landing/planWeights: the weakest concepts get the most, the mastered
 * one a single heading's worth). No words but the sections' names (owner,
 * 2026-12-08: the bar with its caption, tiers, title and takeaways was "too
 * much text" and did not show the actual thing); a section's body is drawn
 * as lines of text, not written out.
 *
 * Pinned, the sections are where the map's four nodes land: each row starts
 * as a solid block of its node's colour (the puppet opens into exactly that
 * box, measure.ts reads it), then turns to the page's paper with a rule of
 * that colour down its left edge and its lines come in (`--md-page`, 0..1,
 * written by the painter). The names are the painter's copies of the map's
 * own labels, landed in each row's corner. Still, the page as it ends, its
 * names as text (`names`).
 *
 * The rows' fills are the graph's colours (ONE_PALETTE), so a node and its
 * section are one colour.
 */
import type { CSSProperties, Ref } from 'react';
import { tierFill, tierLabel } from '@/components/studyGuide/shared/tiers';
import type { GuideDetail } from '@/lib/studyGuide/types';
import { cn } from '@/lib/cn';
import { ONE_PALETTE } from './GuideLayer';

/** Where a landed name sits in its row (px from the row's corner). */
export const NAME_INSET = { x: 18, y: 13 } as const;

/** A row: solid in its colour while `--md-page` is 0, the page's paper with
 *  a rule of its colour once it is 1. Never shorter than its heading. */
const ROW = cn(
  'relative min-h-11 basis-0 overflow-hidden rounded-md [container-type:size]',
  '[background:color-mix(in_srgb,var(--fill)_calc(100%_-_88%_*_var(--md-page,0)),var(--color-bg-panel))]',
  'shadow-[inset_4px_0_0_var(--fill)]',
);

/** A row's body: lines of text, under its heading. A column that runs out
 *  of room wraps its next lines into a column out of view, so a line is
 *  never cut; a row with room for fewer than two lines (the mastered one)
 *  is its heading alone. */
const BODY = 'absolute inset-x-[18px] bottom-3 top-[46px] flex flex-col flex-wrap gap-y-2.5 overflow-hidden opacity-[var(--md-page,0)] [@container(max-height:92px)]:hidden';
const LINE = 'block h-2 rounded-full bg-border-strong';

/** The lines' lengths (% of the row), a paragraph's ragged edge. */
const LINES = [96, 91, 94, 63, 92, 88, 95, 71, 90, 94, 58, 93, 89, 76];

const NAME = 'm-0 absolute left-[18px] top-[13px] font-sans text-base font-semibold leading-5 text-text';

interface SheetProps {
  guide: GuideDetail;
  /** The names as text (still); pinned, the painter lands its copies. */
  names?: boolean;
  /** Pinned: hidden from a screen reader (the picture is said once, under
   *  the statement). */
  unseen?: boolean;
  sheetRef?: Ref<HTMLDivElement>;
  className?: string;
  style?: CSSProperties;
}

export function GuideSheet({ guide, names = false, unseen = false, sheetRef, className, style }: SheetProps) {
  const rows = guide.content.sections.map((s) => ({ name: s.concept ?? s.title, tier: s.tier, weight: s.weight }));
  const said = rows.map((r) => `${r.name}, ${tierLabel(r.tier).toLowerCase()}`).join('; ');
  return (
    <div
      ref={sheetRef}
      role={unseen ? undefined : 'img'}
      aria-hidden={unseen || undefined}
      aria-label={unseen ? undefined : `The Exam 2 study guide’s sections, the longest for the weakest: ${said}.`}
      data-guide-sheet
      className={cn('flex flex-col gap-1.5', className)}
      style={{ ...ONE_PALETTE, ...style }}
    >
      {rows.map((row, i) => (
        <div key={`${i}-${row.name}`} className={ROW} style={{ flexGrow: Math.max(row.weight, 1), '--fill': tierFill(row.tier) } as CSSProperties}>
          {names && <p className={NAME}>{row.name}</p>}
          <span aria-hidden className={BODY}>
            {LINES.map((w, j) => (
              <span key={j} className="block w-full shrink-0">
                <span className={LINE} style={{ width: `${w}%` }} />
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}
