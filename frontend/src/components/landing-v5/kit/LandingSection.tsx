'use client';

/**
 * The section shell every section below the hero is built on. It owns the
 * id, the heading wiring (the section is labelled by its statement), the
 * vertical air, the measure, the layout, the statement's display step and
 * the section's one entrance (kit/Entrance): the copy group enters once; the
 * piece beside it (a ProductFrame, a list) has no entrance of its own.
 *
 * What a section says: one statement, one sentence. Split
 * layouts align to the top, so the statement starts level with its piece
 * and no seam opens above a tall frame.
 *
 * The statement is one line (oneLine.ts): it never wraps, and its size
 * comes down where its box is narrower than its words.
 */
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { ENTER, useEntrance } from './Entrance';
import { DISPLAY_STEP, SECTION_Y, SECTION_Y_TIGHT, SENTENCE, WRAP, type DisplayStep } from './typography';
import { fitOneLine } from './oneLine';

export type SectionLayout = 'centred' | 'piece-right' | 'piece-left' | 'text';
export type SectionSpacing = 'normal' | 'tight';

export interface LandingSectionProps {
  /** The section's id (anchors, skip links); the statement's id is
   *  `${id}-title`. */
  id: string;
  /** The h2, one line. One node: never split into words for an animation. */
  statement: ReactNode;
  /** One sentence, at most about 20 words. */
  sentence?: ReactNode;
  /**
   * centred:     the copy centred above the piece, which runs the full measure.
   * piece-right: the copy in a narrow left column, the piece to its right.
   * piece-left:  the piece on the left, the copy to its right (above it on
   *              a phone, where every layout stacks copy first).
   * text:        the copy alone, left-aligned; children (a list, answers)
   *              sit under it.
   */
  layout: SectionLayout;
  /** The statement's display step (default d3; d1 is for the ending). */
  step?: DisplayStep;
  /** The air above and below: `normal` (default, about 108 px each side at
   *  900 px tall) or `tight` (about 68: the page's tail). */
  spacing?: SectionSpacing;
  /** The copy group's one entrance (default true). False: the copy is as
   *  the server drew it, no motion. */
  entrance?: boolean;
  /** Under the sentence, in the copy column (a link, a button). Enters last. */
  after?: ReactNode;
  /** The piece. */
  children?: ReactNode;
  className?: string;
  /** Classes for the piece's column. */
  pieceClassName?: string;
  testid?: string;
}

const GRID: Record<SectionLayout, string> = {
  centred: 'flex flex-col items-center gap-[clamp(32px,_5vh,_56px)]',
  'piece-right': 'grid items-start gap-x-16 gap-y-10 lg:grid-cols-[5fr_7fr]',
  'piece-left': 'grid items-start gap-x-16 gap-y-10 lg:grid-cols-[7fr_5fr]',
  text: 'flex flex-col items-start gap-[clamp(28px,_4vh,_48px)]',
};

export function LandingSection({
  id,
  statement,
  sentence,
  layout,
  step = 'd3',
  spacing = 'normal',
  entrance = true,
  after,
  children,
  className,
  pieceClassName,
  testid,
}: LandingSectionProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef, entrance);
  const centred = layout === 'centred';
  const split = layout === 'piece-right' || layout === 'piece-left';
  const part = (cls: string) => (entrance ? cls : undefined);

  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-testid={testid}
      className={cn('relative z-1', spacing === 'tight' ? SECTION_Y_TIGHT : SECTION_Y, className)}
    >
      <div className={cn(WRAP, GRID[layout])}>
        <div
          ref={copyRef}
          className={cn(
            entrance && ENTER.group,
            'flex flex-col gap-4',
            centred && 'items-center text-center',
            // On a wide window the copy stands beside a piece: it starts a
            // line lower than the frame's top edge, level with its contents.
            split && 'lg:pt-2',
            layout === 'piece-left' && 'lg:order-2',
            // The copy alone runs its column's whole width. Left to its own
            // words the group was as wide as the statement, so on a window
            // narrower than the words (under about 300 px) the statement
            // ran past the column instead of being fitted to it.
            layout === 'text' && 'w-full',
          )}
        >
          <h2 id={`${id}-title`} ref={fitOneLine} className={cn(DISPLAY_STEP[step], part(ENTER.statement))}>
            {statement}
          </h2>
          {sentence && <p className={cn(SENTENCE, part(ENTER.sentence), centred ? 'max-w-[44ch]' : 'max-w-[34ch]')}>{sentence}</p>}
          {after && <div className={cn(part(ENTER.after), 'mt-2')}>{after}</div>}
        </div>
        {children && (
          <div className={cn('w-full min-w-0', layout === 'piece-left' && 'lg:order-1', pieceClassName)}>{children}</div>
        )}
      </div>
    </section>
  );
}
