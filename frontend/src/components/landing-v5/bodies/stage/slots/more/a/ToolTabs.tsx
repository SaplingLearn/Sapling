'use client';

/**
 * The index: the tools' names as one horizontal tab row (the WAI-ARIA tabs
 * pattern: one tab in the tab order; Left / Right move along the row and
 * choose as they go, wrapping; Home / End), then one wide pane holding the
 * chosen tool's real component (PaneStack), then a caption: the chosen
 * tool's one line, and what the visitor is looking at.
 *
 * The pane leads. It runs the page's whole measure, wider than the loop's
 * frame above it, and the names sit on one line above it like a figure's
 * keys, so the section never reads as a second loop (the loop is a column
 * of steps beside a frame). One forest bar under the row travels to the
 * chosen name (useTabMarker; transform only). Only the chosen tool's line
 * is shown, under the pane, and a new line fades in where the old one was.
 *
 * On a phone the row scrolls sideways under the finger (full bleed, the
 * chosen name kept in view) over the same one pane at the phone's own
 * layouts. Nothing moves by itself. Pointing at, touching or focusing a
 * name fetches its pane's chunk ahead.
 */
import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import { SCOPE_LINE } from '@/lib/landing/bodies/stage/story';
import { cn } from '@/lib/cn';
import { PaneStack } from './PaneStack';
import { preloadTool } from './ToolPane';
import { TOOLS, toolForKey, type ToolKey } from './tools';
import { usePhone } from './usePhone';
import { useShownPane } from './useShownPane';
import { useTabMarker } from './useTabMarker';

/** Full bleed on a phone (the row scrolls to the window's edges), the
 *  page's gutter kept as the row's own padding. */
const ROW =
  'relative -mx-[max(4.2vw,_22px)] flex snap-x gap-x-[clamp(22px,_2.8vw,_44px)] overflow-x-auto overscroll-x-contain px-[max(4.2vw,_22px)] scroll-px-[max(4.2vw,_22px)] [scrollbar-width:none] md:mx-0 md:overflow-visible md:px-0 md:scroll-px-0 [&::-webkit-scrollbar]:hidden';
const TAB = cn(
  'shrink-0 snap-start cursor-pointer touch-manipulation border-0 bg-transparent px-0 pb-3.5 pt-1 text-left outline-none',
  'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
);
const NAME =
  'block whitespace-nowrap font-display text-[length:clamp(1.125rem,_1.5vw,_1.375rem)] font-semibold leading-[1.2] tracking-[-0.01em] [transition:color_var(--dur)_var(--ease-out)] motion-reduce:transition-none';
const BAR =
  'pointer-events-none absolute bottom-0 left-0 h-[3px] w-[100px] origin-left rounded-none bg-brand-forest [transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none';
const LINE_MOTION = '[transition:opacity_var(--dur-slow)_var(--ease-out)] starting:opacity-0 motion-reduce:transition-none';

export function ToolTabs() {
  const base = useId();
  const phone = usePhone();
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState<ReadonlySet<ToolKey>>(() => new Set([TOOLS[0].key]));
  const list = useRef<HTMLDivElement>(null);
  const marker = useTabMarker(list, active);
  const { shown, onReady } = useShownPane(active, TOOLS.length);

  const choose = useCallback((i: number, focus: boolean) => {
    const key = TOOLS[i].key;
    setActive(i);
    setVisited((v) => (v.has(key) ? v : new Set(v).add(key)));
    if (focus) list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus({ preventScroll: true });
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = toolForKey(e.key, active);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    choose(next, true);
  };
  const id = (part: 'tab' | 'panel' | 'line', key: ToolKey) => `${base}-${part}-${key}`;
  const tool = TOOLS[active];

  return (
    <div className="flex flex-col" data-testid="more-a-tabs">
      <div className="border-b border-moss-200">
        <div ref={list} role="tablist" aria-label="Tools" aria-orientation="horizontal" onKeyDown={onKeyDown} className={ROW}>
          {TOOLS.map((t, i) => {
            const on = i === active;
            const warm = () => preloadTool(t.key);
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={id('tab', t.key)}
                aria-selected={on}
                aria-controls={id('panel', t.key)}
                aria-describedby={on ? id('line', t.key) : undefined}
                tabIndex={on ? 0 : -1}
                onClick={() => choose(i, false)}
                onPointerEnter={warm}
                onPointerDown={warm}
                onFocus={warm}
                className={TAB}
              >
                <span data-part="name" className={cn(NAME, on ? 'text-moss-900' : 'text-moss-700 [@media(hover:hover)]:hover:text-moss-900')}>
                  {t.name}
                </span>
              </button>
            );
          })}
          {marker && (
            <span aria-hidden data-testid="more-a-bar" className={BAR} style={{ transform: `translateX(${marker.x}px) scaleX(${marker.w / 100})` }} />
          )}
        </div>
      </div>
      <div className="mt-5">
        <PaneStack shown={shown} visited={visited} phone={phone} onReady={onReady} id={id} />
      </div>
      <div className="mt-4 flex flex-col gap-x-8 gap-y-1.5 md:flex-row md:items-baseline md:justify-between">
        <p key={tool.key} id={id('line', tool.key)} className={cn('m-0 text-[length:clamp(16px,_1.2vw,_18px)] font-medium leading-[1.45] text-moss-900 text-pretty', LINE_MOTION)}>
          {tool.line}
        </p>
        <p className="m-0 shrink-0 text-base leading-[1.45] text-moss-700">{SCOPE_LINE}</p>
      </div>
    </div>
  );
}
