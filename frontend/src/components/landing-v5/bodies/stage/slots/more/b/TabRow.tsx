'use client';

/**
 * The tour's tabs (the WAI-ARIA tabs pattern: one tab stop, the arrows move
 * and select, Home and End jump).
 *
 * Wide: one centred row of the tools' names, each over a hairline. The
 * selected tab's hairline is full; while autoplay runs it fills over the
 * tool's time instead, the stage's own underline grammar (LoopRail). Beside
 * the row, while autoplay exists, the round Pause / Play button.
 *
 * Phone: one segmented control the column's width, four equal segments (a
 * tool's short name where the long one would not fit), every tool in view
 * at once and nothing to scroll sideways. The selected segment is filled;
 * while autoplay runs its hairline fills inside its foot. The button moves
 * under the frame (./ToolTabs), so the four segments keep the whole width.
 *
 * Contrast: names are moss-700 (8.5:1 on the page) or moss-900 when
 * selected; the selection is also the full hairline (the filled segment on
 * a phone), not colour alone.
 */
import { useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import { AutoplayButton } from './AutoplayButton';
import type { Autoplay } from './useAutoplay';
import type { Tool } from './tools';

export interface TabRowProps {
  /** The ids' prefix. */
  id: string;
  tools: readonly Tool[];
  index: number;
  onPick: (i: number) => void;
  autoplay: Autoplay;
  /** A phone's layout: the button stands under the frame instead. */
  phone: boolean;
}

export const tabId = (id: string, key: string) => `${id}-tab-${key}`;
export const panelId = (id: string) => `${id}-panel`;

const TAB = cn(
  'relative flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap border-0 bg-transparent font-sans font-semibold',
  'outline-none touch-manipulation [-webkit-tap-highlight-color:transparent]',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
  '[transition:color_var(--dur-fast)_var(--ease-out),background-color_var(--dur-fast)_var(--ease-out)]',
  // Wide: a name over its hairline.
  'sm:min-h-11 sm:rounded-md sm:px-4 sm:pb-3.5 sm:pt-2 sm:text-xl sm:leading-[1.3]',
  // Phone: one segment of the control.
  'max-sm:min-h-10 max-sm:min-w-0 max-sm:rounded-full max-sm:px-1 max-sm:text-md max-[359px]:text-sm',
);

/** The selected tab, and the rest. On a phone the selected segment is filled. */
const TAB_ON = 'text-moss-900 max-sm:bg-moss-900 max-sm:text-white';
const TAB_OFF = 'text-moss-700 hover:text-moss-900 max-sm:active:bg-moss-200';

/** The hairline under a tab; on a phone only the playing segment has one. */
const track = (on: boolean, playing: boolean) =>
  cn(
    'absolute bottom-0 h-0.5 overflow-hidden rounded-full bg-moss-200/70 sm:inset-x-4',
    'max-sm:bottom-1.5 max-sm:inset-x-[22%] max-sm:bg-white/25',
    !(on && playing) && 'max-sm:hidden',
  );

/** How far a key moves the selection. */
const MOVES: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

function TabName({ tool }: { tool: Tool }) {
  if (!tool.short) return <span data-name>{tool.name}</span>;
  return (
    <>
      <span data-name className="max-sm:hidden">
        {tool.name}
      </span>
      <span aria-hidden className="sm:hidden">
        {tool.short}
      </span>
    </>
  );
}

export function TabRow({ id, tools, index, onPick, autoplay, phone }: TabRowProps) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[e.key];
    if (!move) return;
    e.preventDefault();
    const next = move(index, tools.length);
    onPick(next);
    tabs.current[next]?.focus({ preventScroll: true });
  };

  return (
    <div className="relative mx-auto flex w-full items-center sm:w-max">
      <div
        role="tablist"
        aria-label="Tools"
        onKeyDown={onKeyDown}
        className={cn(
          'flex min-w-0 flex-1 gap-1 sm:justify-center',
          'max-sm:grid max-sm:grid-cols-4 max-sm:gap-0.5 max-sm:rounded-full max-sm:bg-moss-100 max-sm:p-1',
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
              aria-label={tool.short ? tool.name : undefined}
              tabIndex={on ? 0 : -1}
              data-testid={`landing-tools-tab-${tool.key}`}
              onClick={() => onPick(i)}
              onPointerEnter={() => void tool.load()}
              className={cn(TAB, on ? TAB_ON : TAB_OFF)}
            >
              <TabName tool={tool} />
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
      {!phone && (
        <AutoplayButton
          autoplay={autoplay}
          controls={panelId(id)}
          className="max-sm:hidden sm:absolute sm:left-full sm:top-1/2 sm:ml-4 sm:-translate-y-[calc(50%_+_3px)]"
        />
      )}
    </div>
  );
}
