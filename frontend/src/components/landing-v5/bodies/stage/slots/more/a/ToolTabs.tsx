'use client';

/**
 * The index on a wide window: the tools as a vertical tab list on the left
 * (the WAI-ARIA tabs pattern: one tab in the tab order, the arrow keys and
 * Home / End move along the list and choose as they go, wrapping), and one
 * fixed pane on the right that holds the chosen tool's real component.
 *
 * The pane's box is fixed, so nothing on the page moves when the choice
 * changes. Every pane is stacked in it; the chosen one is shown and the
 * one it replaces fades out under it (opacity only, 120 ms out, 180 ms in,
 * starting together), so a switch reads as one surface changing, never as
 * an empty frame. Reduced motion: the swap is instant. A pane mounts the
 * first time it is chosen and is kept after, so a flashcard review half
 * done is where it was on the way back. Nothing moves by itself.
 *
 * The chosen row is marked by one paper block (the frame's own surface)
 * that travels behind the list (useIndicator), and by its name's darker
 * ink. Pointing at or focusing a row fetches its pane's chunk ahead.
 */
import { useCallback, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { SCOPE_LINE } from '@/lib/landing/bodies/stage/story';
import { cn } from '@/lib/cn';
import { ToolPane, preloadTool } from './ToolPane';
import { ToolText } from './ToolText';
import { TOOLS, toolForKey, type ToolKey } from './tools';
import { useIndicator } from './useIndicator';

const ON = 'visible z-1 opacity-100 [transition:opacity_180ms_var(--ease-out),visibility_0s]';
const OFF = 'invisible opacity-0 [transition:opacity_120ms_var(--ease-out),visibility_0s_linear_120ms]';
/** The pane's height, and the list's: the two columns end level. */
const TALL = 'h-[620px]';
/** The marker: the frame's own paper, with a forest rule at its left edge
 *  so the choice reads at a glance (the paper alone is too close to the
 *  page's ground to mark a state). */
const MARK =
  "pointer-events-none absolute inset-x-0 top-0 rounded-lg border border-border bg-bg shadow-sm [transition:transform_200ms_var(--ease-out)] motion-reduce:transition-none before:absolute before:inset-y-5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-brand-forest before:content-['']";
const ROW = 'relative z-1 flex min-h-0 w-full flex-1 cursor-pointer touch-manipulation flex-col justify-center rounded-lg border-0 bg-transparent px-6 py-3 text-left';

/** Panes whose first focusable thing is not at their top take focus
 *  themselves (the tabs pattern): all but the predictor, which opens on a
 *  button. The flashcards' panel is where their keys are pressed. */
const focusable = (key: ToolKey) => key !== 'grades';

export function ToolTabs() {
  const base = useId();
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState<ReadonlySet<ToolKey>>(() => new Set([TOOLS[0].key]));
  const [inPane, setInPane] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const mark = useIndicator(list, active);

  const choose = useCallback((i: number, focus: boolean) => {
    const key = TOOLS[i].key;
    setActive(i);
    setVisited((v) => (v.has(key) ? v : new Set(v).add(key)));
    if (focus) list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = toolForKey(e.key, active);
    if (next === null) return;
    e.preventDefault();
    choose(next, true);
  };
  const onPaneBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInPane(false);
  };
  const id = (part: 'tab' | 'panel', key: ToolKey) => `${base}-${part}-${key}`;

  return (
    <div className="grid grid-cols-[minmax(0,_19rem)_minmax(0,_1fr)] items-start gap-x-[clamp(32px,_4vw,_64px)]" data-testid="more-a-tabs">
      <div ref={list} role="tablist" aria-orientation="vertical" aria-label="Tools" onKeyDown={onKeyDown} className={cn(TALL, 'relative flex flex-col gap-1')}>
        {mark && <span aria-hidden data-testid="more-a-mark" className={MARK} style={{ transform: `translateY(${mark.y}px)`, height: mark.h }} />}
        {TOOLS.map((tool, i) => {
          const on = i === active;
          return (
            <button
              key={tool.key}
              type="button"
              role="tab"
              id={id('tab', tool.key)}
              aria-selected={on}
              aria-controls={id('panel', tool.key)}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(i, false)}
              onPointerEnter={() => preloadTool(tool.key)}
              onFocus={() => preloadTool(tool.key)}
              className={cn(ROW, !on && '[@media(hover:hover)]:hover:[&>span:first-child]:text-moss-900')}
            >
              <ToolText tool={tool} on={on} />
            </button>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <div className={cn(TALL, 'relative')}>
          {TOOLS.map((tool, i) => {
            const on = i === active;
            return (
              <div
                key={tool.key}
                role="tabpanel"
                id={id('panel', tool.key)}
                aria-labelledby={id('tab', tool.key)}
                tabIndex={focusable(tool.key) ? 0 : undefined}
                aria-keyshortcuts={tool.key === 'cards' ? 'Space 1 2 3' : undefined}
                onFocus={() => setInPane(true)}
                onBlur={onPaneBlur}
                className={cn('absolute inset-0 rounded-xl motion-reduce:transition-none', on ? ON : OFF)}
              >
                {visited.has(tool.key) && <ToolPane tool={tool.key} keys={on && inPane && tool.key === 'cards'} />}
              </div>
            );
          })}
        </div>
        <p className="m-0 text-base leading-[1.45] text-moss-700">{SCOPE_LINE}</p>
      </div>
    </div>
  );
}
