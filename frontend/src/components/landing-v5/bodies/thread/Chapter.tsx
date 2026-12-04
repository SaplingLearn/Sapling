'use client';

/**
 * A chapter of the loop with its frame beside it (Map, Ask, Check): the
 * kit's section contract (labelled by its one-node statement, one entrance
 * on the copy group, the frame with none of its own), on the page's spine,
 * with two things the kit's shell does not have:
 *
 *   - wide, the copy arrives level with its frame's top and rides beside it
 *     (sticky, near the window's middle) down to the chapter's seam, so the
 *     copy column is never a blank band beside a frame scrolling past;
 *   - an `aside`: what the frame's result shows, where the reader is looking.
 *     Wide, it sits in the copy column under the copy (and it is what
 *     stays); on a phone, straight under the frame. In the DOM it follows
 *     the frame, so Tab reaches it after the frame's own controls, in the
 *     order it is read.
 *
 * Its label is the chapter's number, set in the display face a step above
 * the word so the page's one sequence registers, then its loop word. The
 * statement is a landing place for the page's ways back (scroll margin
 * under the bar, focusable by script only).
 */
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { DISPLAY_STEP, ENTER, LABEL, SENTENCE, WRAP, useEntrance } from '../../kit';
import { CHAPTER_Y, MARK, SPINE } from './copy';

/** "2 Ask": the number, in the display face a step above the word, then
 *  the word, both in the label's green, on one baseline: the page's one
 *  sequence, in one colour. One text run for a screen reader ("2 Ask"). */
export function ChapterLabel({ n, children }: { n: number; children: ReactNode }) {
  return (
    <p className={cn(LABEL, ENTER.label, 'flex items-baseline gap-3')}>
      <span className={cn(MARK, 'leading-none tabular-nums')}>{n}</span>{' '}
      <span>{children}</span>
    </p>
  );
}

/** A chapter's copy without an aside, wide: it starts level with its
 *  frame's top and, as the frame scrolls, holds near the window's middle
 *  (never under the bar), riding beside the frame to the chapter's seam. */
const COPY_BESIDE = 'lg:sticky lg:top-[max(112px,_calc(50svh_-_180px))] lg:self-start';

export interface ChapterProps {
  id: string;
  n: number;
  label: string;
  statement: string;
  /** The one sentence: a string, or a node that is its own paragraph. */
  sentence: ReactNode;
  /** The frame, and anything that hangs under it. */
  children: ReactNode;
  /** The frame's result, in view: under the copy wide, under the frame on a
   *  phone. */
  aside?: ReactNode;
  /** The section's own classes. */
  className?: string;
  testid?: string;
}

export function Chapter({ id, n, label, statement, sentence, children, aside, className, testid }: ChapterProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-testid={testid} className={cn('relative z-1 focus:outline-none', CHAPTER_Y, className)}>
      {/* With an aside, two rows wide: the copy, then the aside, beside a
          frame that spans both; the second row takes the frame's spare
          height, so the aside sits right under the copy and can stay. */}
      <div className={cn(WRAP, SPINE, 'items-start gap-y-10', aside && 'lg:grid-rows-[auto_1fr] lg:gap-y-8')}>
        <div
          ref={copyRef}
          className={cn(ENTER.group, 'flex flex-col gap-4 lg:col-start-1 lg:row-start-1 lg:pt-2', !aside && COPY_BESIDE)}
        >
          <ChapterLabel n={n}>{label}</ChapterLabel>
          {/* 13ch: every statement wraps the same way at every width. */}
          <h2 id={`${id}-title`} className={cn(DISPLAY_STEP.d3, ENTER.statement, 'max-w-[13ch] scroll-mt-32 focus:outline-none')}>
            {statement}
          </h2>
          {typeof sentence === 'string' ? <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[34ch]')}>{sentence}</p> : sentence}
        </div>
        <div className={cn('w-full min-w-0 lg:col-start-2 lg:row-start-1', aside && 'lg:row-span-2')}>{children}</div>
        {aside && <div className="w-full min-w-0 lg:sticky lg:top-28 lg:col-start-1 lg:row-start-2">{aside}</div>}
      </div>
    </section>
  );
}
