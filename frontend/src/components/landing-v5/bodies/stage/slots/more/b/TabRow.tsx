'use client';

/**
 * The tour's tabs: one centred row of the tools' names (the WAI-ARIA tabs
 * pattern: one tab stop, the arrows move and select, Home and End jump), each
 * over a hairline. The selected tab's hairline is full; while autoplay runs
 * it fills over the tool's time instead, the stage's own underline grammar
 * (LoopRail). Beside the row, while autoplay exists, one round Pause / Play
 * button (WCAG 2.2.2).
 *
 * On a phone the row is a strip of chips that scrolls sideways under the
 * page's gutter, and the button stands at its end. The selected chip is the
 * filled one; while autoplay runs its hairline fills inside its foot. The
 * selected chip is kept in view as autoplay moves on.
 *
 * Contrast: names are moss-700 (8.5:1 on the page) or moss-900 when
 * selected; the selection is also the full hairline, not colour alone.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import type { Autoplay } from './useAutoplay';
import type { Tool } from './tools';

export interface TabRowProps {
  /** The ids' prefix. */
  id: string;
  tools: readonly Tool[];
  index: number;
  onPick: (i: number) => void;
  autoplay: Autoplay;
}

export const tabId = (id: string, key: string) => `${id}-tab-${key}`;
export const panelId = (id: string) => `${id}-panel`;

const TAB = cn(
  'relative flex min-h-11 shrink-0 cursor-pointer items-center whitespace-nowrap border-0 bg-transparent px-4 pb-3.5 pt-2',
  'font-sans text-xl font-semibold leading-[1.3] outline-none touch-manipulation [-webkit-tap-highlight-color:transparent]',
  'rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
  '[transition:color_var(--dur-fast)_var(--ease-out),background-color_var(--dur-fast)_var(--ease-out),border-color_var(--dur-fast)_var(--ease-out)]',
  // A phone's chip: a pill, its hairline inside its foot.
  'max-sm:min-h-11 max-sm:rounded-full max-sm:border max-sm:border-solid max-sm:px-4 max-sm:py-2 max-sm:text-base',
);

/** The selected tab, and the rest. On a phone the selected chip is filled. */
const TAB_ON = 'text-moss-900 max-sm:border-moss-900 max-sm:bg-moss-900 max-sm:text-white';
const TAB_OFF = 'text-moss-700 hover:text-moss-900 max-sm:border-moss-200';

/** The hairline under a tab; on a phone only the playing chip has one. */
const track = (on: boolean, playing: boolean) =>
  cn(
    'absolute inset-x-4 bottom-0 h-0.5 overflow-hidden rounded-full bg-moss-200/70',
    'max-sm:bottom-1.5 max-sm:inset-x-5 max-sm:bg-white/25',
    !(on && playing) && 'max-sm:hidden',
  );

/** How far a key moves the selection. */
const MOVES: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

function PlayGlyph({ playing }: { playing: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-current">
      {playing ? (
        <>
          <rect x="2" y="1.5" width="2.6" height="9" rx="0.8" />
          <rect x="7.4" y="1.5" width="2.6" height="9" rx="0.8" />
        </>
      ) : (
        <path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l7-4.2a.6.6 0 0 0 0-1L3.9 1.3A.6.6 0 0 0 3 1.8Z" />
      )}
    </svg>
  );
}

export function TabRow({ id, tools, index, onPick, autoplay }: TabRowProps) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const strip = useRef<HTMLDivElement>(null);

  // A phone's strip keeps the selected chip in view (sideways only: the
  // page never moves for it).
  useEffect(() => {
    const row = strip.current;
    const tab = tabs.current[index];
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    const left = tab.offsetLeft - row.offsetLeft;
    if (left >= row.scrollLeft && left + tab.offsetWidth <= row.scrollLeft + row.clientWidth) return;
    row.scrollTo({ left: Math.max(0, left - (row.clientWidth - tab.offsetWidth) / 2), behavior: autoplay.available ? 'smooth' : 'auto' });
  }, [index, autoplay.available]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[e.key];
    if (!move) return;
    e.preventDefault();
    const next = move(index, tools.length);
    onPick(next);
    tabs.current[next]?.focus({ preventScroll: true });
  };

  return (
    <div className="relative mx-auto flex items-center sm:w-max max-sm:-mx-[max(4.2vw,_22px)]">
      <div
        ref={strip}
        role="tablist"
        aria-label="Tools"
        onKeyDown={onKeyDown}
        className={cn(
          'flex min-w-0 flex-1 gap-1 sm:justify-center',
          'max-sm:gap-2 max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:px-[max(4.2vw,_22px)] max-sm:py-1 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden',
        )}
      >
        {tools.map((tool, i) => {
          const on = i === index;
          return (
            <button
              key={tool.key}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              id={tabId(id, tool.key)}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={panelId(id)}
              tabIndex={on ? 0 : -1}
              data-testid={`landing-tools-tab-${tool.key}`}
              onClick={() => onPick(i)}
              onPointerEnter={() => void tool.load()}
              className={cn(TAB, on ? TAB_ON : TAB_OFF)}
            >
              {tool.name}
              <span aria-hidden className={track(on, autoplay.playing)}>
                {on && (
                  <span
                    ref={autoplay.fillRef}
                    className={cn('block h-full origin-left bg-brand-forest max-sm:bg-white', autoplay.playing ? '[transform:scaleX(0)]' : '[transform:none]')}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
      {autoplay.available && (
        <button
          type="button"
          data-autoplay-toggle
          aria-controls={panelId(id)}
          aria-label={autoplay.playing ? 'Pause autoplay' : 'Play autoplay'}
          title={autoplay.playing ? 'Pause autoplay' : 'Play autoplay'}
          onClick={autoplay.toggle}
          className={cn(
            'grid size-9 max-sm:size-11 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-full border border-solid border-moss-200 bg-transparent p-0 text-moss-900',
            '[transition:background-color_var(--dur-fast)_var(--ease-out),scale_var(--dur-fast)_var(--ease-out)] hover:bg-moss-50 active:scale-[0.94] active:bg-moss-100',
            'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
            'sm:absolute sm:left-full sm:top-1/2 sm:ml-4 sm:-translate-y-[calc(50%_+_3px)] max-sm:ml-1.5 max-sm:mr-[max(4.2vw,_22px)]',
          )}
        >
          <PlayGlyph playing={autoplay.playing} />
        </button>
      )}
    </div>
  );
}
