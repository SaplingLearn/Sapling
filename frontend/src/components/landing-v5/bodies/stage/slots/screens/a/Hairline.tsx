'use client';

/**
 * The tour's progress line, on the active page's tab: a hairline that fills
 * left to right over the page's dwell and, when full, moves the tour on.
 * One compositor animation (a scaleX on the Web Animations API, linear, as
 * a progress bar should be), paused whenever the tour is: out of view, or
 * paused. A new page mounts a new line (the caller keys it by page), so it
 * always starts empty. Only the picker on screen draws one, so there is
 * never a second line to advance the tour twice.
 */
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';

export interface HairlineProps {
  /** The line fills while true and holds where it is while false. */
  running: boolean;
  durationMs: number;
  onDone: () => void;
  /** The track and fill colours (the rail is olive, a chip is olive too). */
  className?: string;
}

export function Hairline({ running, durationMs, onDone, className }: HairlineProps) {
  const fill = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const el = fill.current;
    if (!el || typeof el.animate !== 'function') return;
    const a = el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: durationMs,
      easing: 'linear',
      fill: 'both',
    });
    a.pause();
    a.onfinish = () => done.current();
    anim.current = a;
    return () => {
      a.onfinish = null;
      a.cancel();
      anim.current = null;
    };
  }, [durationMs]);

  useEffect(() => {
    const a = anim.current;
    if (!a) return;
    if (running) a.play();
    else a.pause();
  }, [running]);

  return (
    <span aria-hidden className={cn('pointer-events-none absolute h-0.5 overflow-hidden rounded-full bg-white/25', className)}>
      <span ref={fill} className="absolute inset-0 origin-left scale-x-0 rounded-full bg-white" />
    </span>
  );
}
