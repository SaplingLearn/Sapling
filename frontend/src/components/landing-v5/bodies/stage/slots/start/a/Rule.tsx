'use client';

/**
 * The wide timeline: the term as one rule, Week 1 at its left end and
 * finals at its right, the five stops on it as a real tablist, then the
 * picked stop's one line and its frame (the tabpanel).
 *
 *   Week 1        Week 3        Week 5        Week 6                 Week 15
 *   ●━━━━━━━━━━━━━●━━━━━━━━━━━━━◉─────────────○──────────────────────────○
 *   Syllabus in   The map       Weekly        Exam 2’s guide          Finals
 *                 fills in      quizzes
 *
 * Each stop's mark sits on a fifth of the rule, finals at its end: the run
 * from week 6 to week 15 is the longest, as it is. The rule fills from Week
 * 1 to the picked stop (a scale, --dur-slow, the page's ease-out; interrupted,
 * it turns from where it is), and each mark it passes fills as the line
 * reaches it. The stops' names and weeks do not move.
 *
 * Keyboard: the tablist is one Tab stop; the arrow keys, Home and End move
 * between stops and show each as they go (the frames are cheap, and the
 * line says at once what each is), the frame cutting rather than fading, so
 * a key held or pressed again is never kept waiting. Tab then reaches the
 * panel.
 */
import { useRef, type KeyboardEvent } from 'react';
import { SENTENCE } from '../../../../../kit';
import { STOPS } from '@/lib/landing/slots/start-a/stops';
import { cn } from '@/lib/cn';
import { STOP_NAME, STOP_WEEK, markClass, markDelay, stopAt } from './parts';
import { StopFrame } from './StopFrame';

export interface RuleProps {
  active: number;
  from: number;
  /** The last pick came from the keyboard: the frame cuts to it. */
  keyed: boolean;
  onPick: (i: number, keyed?: boolean) => void;
  /** Ids for the tabs and the panel. */
  baseId: string;
  className?: string;
}

const KEYS: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

export function Rule({ active, from, keyed, onPick, baseId, className }: RuleProps) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const last = STOPS.length - 1;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = KEYS[e.key];
    if (!move) return;
    e.preventDefault();
    const next = move(active, STOPS.length);
    onPick(next, true);
    tabs.current[next]?.focus();
  };
  const stop = STOPS[active];
  return (
    <div className={className}>
      <div role="tablist" aria-label="The term, week 1 to finals" onKeyDown={onKeyDown} className="relative grid grid-cols-5">
        {/* The rule, through the marks' centres (the week's line, the gap and
            half a mark, all in rem, so it holds when the reader's text size
            is raised), and its fill. */}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-[calc(2.5rem_-_1px)] h-0.5 bg-moss-200">
          <span
            data-term-fill
            className="block h-full origin-left bg-brand-forest [transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none"
            style={{ transform: `scaleX(${stopAt(active)})` }}
          />
        </span>
        {STOPS.map((s, i) => {
          const on = i === active;
          const end = i === last;
          return (
            <button
              key={s.key}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${s.key}`}
              aria-selected={on}
              aria-controls={`${baseId}-panel`}
              tabIndex={on ? 0 : -1}
              data-term-stop={s.key}
              onClick={() => onPick(i)}
              className={cn(
                'group relative flex min-h-11 cursor-pointer flex-col gap-3 border-0 bg-transparent p-0 pb-1 text-left outline-none',
                end && 'items-end text-right',
                // The whole stop is the target, and carries the focus ring.
                "after:absolute after:inset-x-[-12px] after:-inset-y-2 after:rounded-lg after:content-['']",
                'focus-visible:after:outline-2 focus-visible:after:outline-brand-forest focus-visible:after:[outline-style:solid]',
              )}
            >
              <span className={STOP_WEEK}>{s.week}</span>
              <span aria-hidden className="relative block h-4 w-full">
                <span
                  className={cn(
                    'absolute top-0 h-4 w-4 rounded-full border-2',
                    end ? '-right-2' : '-left-2',
                    '[transition:background-color_var(--dur-fast)_var(--ease-out),border-color_var(--dur-fast)_var(--ease-out),box-shadow_var(--dur)_var(--ease-out)] motion-reduce:transition-none',
                    markClass(i, active),
                  )}
                  style={{ transitionDelay: `${markDelay(i, from, active)}ms` }}
                />
              </span>
              <span
                className={cn(
                  STOP_NAME,
                  'pr-4 text-balance [transition:color_var(--dur)_var(--ease-out)]',
                  end && 'pr-0',
                  on ? 'text-moss-900' : 'text-moss-700 group-hover:text-moss-900',
                )}
              >
                {s.name}
              </span>
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${stop.key}`}
        tabIndex={0}
        className="mt-[clamp(28px,_4vh,_44px)] flex flex-col gap-5 rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
      >
        {/* Keyed on the stop: the new line fades in where the old one was.
            The day the frame shows sits at its right, over the frame's edge. */}
        <div
          key={stop.key}
          className={cn('flex items-baseline justify-between gap-6', !keyed && '[transition:opacity_var(--dur-slow)_var(--ease-out)] starting:opacity-0 motion-reduce:transition-none')}
        >
          <p className={cn(SENTENCE, 'm-0 text-moss-900')}>{stop.line}</p>
          <p className={cn(STOP_WEEK, 'm-0 shrink-0')}>{stop.day}</p>
        </div>
        <StopFrame active={stop.key} cut={keyed} />
      </div>
    </div>
  );
}
