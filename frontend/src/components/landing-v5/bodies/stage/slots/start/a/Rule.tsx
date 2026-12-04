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
 * from week 6 to week 15 is the longest, and a break mark on it says the
 * weeks between are left out. The first time the rule is half in view its
 * faint track draws once, Week 1 to finals (a scale, three --dur-slow steps;
 * drawn at once under reduced motion). The rule then fills from Week 1 to
 * the picked stop (a scale, --dur-slow, the page's ease-out; interrupted, it
 * turns from where it is), and each mark it passes fills as the line
 * reaches it (the fill and the halo fade and scale; the ring never
 * animates). The stops' names and weeks do not move.
 *
 * Under the frame a quiet "Next: <stop> →" moves on to the next stop, the
 * focus staying on it; at finals it is gone and the focus goes to the
 * finals tab.
 *
 * Keyboard: the tablist is one Tab stop; the arrow keys, Home and End move
 * between stops and show each as they go (the frames are cheap, and the
 * line says at once what each is), the frame cutting rather than fading, so
 * a key held or pressed again is never kept waiting. Tab then reaches the
 * panel.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SENTENCE, useStage } from '../../../../../kit';
import { STOPS } from '@/lib/landing/slots/start-a/stops';
import { cn } from '@/lib/cn';
import { STOP_NAME, STOP_WEEK, markDelay, stopAt } from './parts';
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

/** A stop's mark: the ring always there; the fill (passed or shown) and the
 *  shown stop's halo fade and scale in, as the line reaches the mark. */
function Mark({ filled, current, end, delay }: { filled: boolean; current: boolean; end: boolean; delay: number }) {
  const move = '[transition:opacity_var(--dur)_var(--ease-out),transform_var(--dur)_var(--ease-out)] motion-reduce:transition-none';
  return (
    <span aria-hidden className={cn('absolute top-0 h-4 w-4', end ? '-right-2' : '-left-2')}>
      <span
        className={cn('absolute -inset-1 rounded-full bg-moss-200', move, current ? 'scale-100 opacity-100' : 'scale-50 opacity-0')}
        style={{ transitionDelay: `${delay}ms` }}
      />
      <span className="absolute inset-0 rounded-full border-2 border-moss-300 bg-bg group-hover:border-moss-700" />
      <span
        className={cn('absolute inset-0 rounded-full bg-moss-900', move, filled ? 'scale-100 opacity-100' : 'scale-50 opacity-0')}
        style={{ transitionDelay: `${delay}ms` }}
      />
    </span>
  );
}

/** The rule's faint track: drawn once, the first time it is half in view. */
function useDrawn(ref: React.RefObject<HTMLElement | null>): boolean {
  const { stage } = useStage(ref);
  const [drawn, setDrawn] = useState(false);
  const now = stage === 'visible' || stage === 'static';
  useEffect(() => {
    if (now) setDrawn(true);
  }, [now]);
  return drawn || now;
}

export function Rule({ active, from, keyed, onPick, baseId, className }: RuleProps) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const drawn = useDrawn(list);
  const last = STOPS.length - 1;
  const onNext = () => {
    const next = active + 1;
    onPick(next);
    // The button is gone at finals: the focus goes to its tab.
    if (next === last) tabs.current[next]?.focus();
  };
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
      <div ref={list} role="tablist" aria-label="The term, week 1 to finals" onKeyDown={onKeyDown} className="relative grid grid-cols-5">
        {/* The rule, through the marks' centres (the week's line, the gap and
            half a mark, all in rem, so it holds when the reader's text size
            is raised), and its fill. */}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 top-[calc(2.5rem_-_1px)] h-0.5 origin-left bg-moss-200',
            '[transition:transform_calc(var(--dur-slow)_*_3)_var(--ease-out)] motion-reduce:scale-x-100 motion-reduce:transition-none',
            drawn ? 'scale-x-100' : 'scale-x-0',
          )}
        >
          <span
            data-term-fill
            className="block h-full origin-left bg-brand-forest [transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none"
            style={{ transform: `scaleX(${stopAt(active)})` }}
          />
        </span>
        {/* The break: weeks 7 to 14 are left out of the run to finals. */}
        <span
          aria-hidden
          className="pointer-events-none absolute left-[80%] top-[calc(2.5rem_-_8px)] h-4 w-2.5 -translate-x-1/2 bg-bg before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:-skew-x-[20deg] before:bg-moss-300 before:content-[''] after:absolute after:inset-y-0 after:right-0 after:w-0.5 after:-skew-x-[20deg] after:bg-moss-300 after:content-['']"
        />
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
                <Mark filled={i <= active} current={on} end={end} delay={markDelay(i, from, active)} />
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
        tabIndex={active === last ? 0 : undefined}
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
        {active < last && (
          <button
            type="button"
            onClick={onNext}
            className="-mt-1 self-end rounded-sm border-0 bg-transparent px-1 py-2 text-base font-medium text-moss-700 outline-none hover:text-moss-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
          >
            Next: {STOPS[active + 1].name} <span aria-hidden>→</span>
          </button>
        )}
      </div>
    </div>
  );
}
