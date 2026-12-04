'use client';

/**
 * The narrow timeline (phones and tablets): the rule stood up, the stops a
 * list down it, and the picked stop open in flow under its name, with its
 * line and its own frame, edge to edge on a phone.
 *
 *   ● Week 1  Syllabus in
 *   ┃  Every date in it lands on your calendar.
 *   ┃  ┌ frame ┐
 *   ○ Week 3  The map fills in
 *   │
 *   ○ Week 15 Finals
 *
 * Each stop is a disclosure (a heading holding a button, aria-expanded),
 * one open at a time: opening one closes the one before, and pressing the
 * open one closes it. When the stop closing is above the one opening, the
 * page would jump up by its height; the page is scrolled by what the
 * pressed stop moved, so it stays under the finger. The line beside the
 * stops is filled down to the open one.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { SENTENCE } from '../../../../../kit';
import { STOPS } from '@/lib/landing/slots/start-a/stops';
import { cn } from '@/lib/cn';
import { STOP_NAME, STOP_WEEK, markClass } from './parts';
import { StopFrameCompact } from './StopFrame';

export interface StackProps {
  active: number;
  onPick: (i: number) => void;
  baseId: string;
  className?: string;
}

/** Keeps the pressed stop where it was on screen across the re-layout its
 *  press causes (a stop above it closing). */
function useStayPut(active: number, open: boolean) {
  const pressed = useRef<{ el: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const p = pressed.current;
    pressed.current = null;
    if (!p) return;
    const moved = p.el.getBoundingClientRect().top - p.top;
    if (Math.abs(moved) > 1) window.scrollBy(0, moved);
  }, [active, open]);
  return (el: HTMLElement) => {
    pressed.current = { el, top: el.getBoundingClientRect().top };
  };
}

export function Stack({ active, onPick, baseId, className }: StackProps) {
  const [closed, setClosed] = useState(false);
  const remember = useStayPut(active, closed);
  const last = STOPS.length - 1;
  return (
    <ol className={cn('relative m-0 list-none p-0', className)}>
      {STOPS.map((s, i) => {
        const open = i === active && !closed;
        const panelId = `${baseId}-stack-${s.key}`;
        return (
          <li key={s.key} className="relative pl-9">
            {/* The rule's piece from this stop's mark down to the next one. */}
            {i < last && (
              <span
                aria-hidden
                className={cn(
                  'absolute -bottom-5 left-[calc(0.5rem_-_1px)] top-5 w-0.5 [transition:background-color_var(--dur)_var(--ease-out)] motion-reduce:transition-none',
                  i < active && !closed ? 'bg-brand-forest' : 'bg-moss-200',
                )}
              />
            )}
            <h3 className="m-0">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                data-term-stop={s.key}
                onClick={(e) => {
                  remember(e.currentTarget);
                  if (i === active) setClosed((c) => !c);
                  else {
                    setClosed(false);
                    onPick(i);
                  }
                }}
                className={cn(
                  'group relative flex min-h-12 w-full cursor-pointer items-baseline gap-x-3 border-0 bg-transparent py-2 pl-0 pr-0 text-left outline-none',
                  "after:absolute after:-inset-y-0.5 after:-left-11 after:-right-2 after:rounded-lg after:content-['']",
                  'focus-visible:after:outline-2 focus-visible:after:outline-brand-forest focus-visible:after:[outline-style:solid]',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'absolute -left-9 top-3 h-4 w-4 rounded-full border-2 [transition:background-color_var(--dur-fast)_var(--ease-out),border-color_var(--dur-fast)_var(--ease-out)] motion-reduce:transition-none',
                    markClass(i, closed ? -1 : active),
                  )}
                />
                <span className={cn(STOP_WEEK, 'w-[4.5rem] shrink-0')}>{s.week}</span>
                <span className={cn(STOP_NAME, open ? 'text-moss-900' : 'text-moss-700 group-hover:text-moss-900')}>{s.name}</span>
              </button>
            </h3>
            <div id={panelId} role="region" aria-label={s.name} hidden={!open} className="pb-8 pt-1">
              {open && (
                <div className="flex flex-col gap-4 [transition:opacity_var(--dur)_var(--ease-out),transform_var(--dur)_var(--ease-out)] starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none">
                  {/* The day the frame shows, as a dateline before the line. */}
                  <p className={cn(SENTENCE, 'm-0 text-moss-900')}>
                    <span className={cn(STOP_WEEK, 'whitespace-nowrap')}>{s.day}</span>
                    <span aria-hidden className="px-2 text-moss-300">·</span>
                    {s.line}
                  </p>
                  {/* Edge to edge on a phone: the frame leaves the list's indent. */}
                  <div className="-ml-9">
                    <StopFrameCompact stop={s.key} />
                  </div>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
