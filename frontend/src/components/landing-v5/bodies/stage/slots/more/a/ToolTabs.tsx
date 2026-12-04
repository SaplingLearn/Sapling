'use client';

/**
 * The index on a wide window: the tools as a vertical tab list on the left
 * (the WAI-ARIA tabs pattern: one tab in the tab order, the arrow keys and
 * Home / End move along the list and choose as they go, wrapping), and one
 * fixed pane on the right that holds the chosen tool's real component.
 *
 * It is laid out on the study loop's grid (STAGE_GRID in bodies/stage/
 * PinnedLoop), so the pane stands exactly under the loop's frame, and the
 * list is the loop's rail in the same type (ToolText): the chosen tool is
 * told by its darker name and line and its filled underline. The rows
 * spread down the pane's height, so the two columns end level.
 *
 * The pane's box is fixed, so nothing on the page moves when the choice
 * changes. Every pane is stacked in it; the chosen one fades in on top
 * (opacity only, --dur-slow) while the one it replaces stays whole under
 * it, then goes, so a switch reads as one surface changing, never as an
 * empty or dimmed frame. A pane chosen for the first time is shown once it
 * has been drawn (useShownPane), so its chunk arriving never shows as a
 * blank frame. Reduced motion: the swap is instant. A pane
 * mounts the first time it is chosen and is kept after, so a flashcard
 * review half done is where it was on the way back. Nothing moves by
 * itself. Pointing at or focusing a row fetches its pane's chunk ahead.
 */
import { useCallback, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { SCOPE_LINE } from '@/lib/landing/bodies/stage/story';
import { cn } from '@/lib/cn';
import { ToolPane, preloadTool } from './ToolPane';
import { ToolRule, ToolText } from './ToolText';
import { TOOLS, toolForKey, type ToolKey } from './tools';
import { useShownPane } from './useShownPane';

/** The loop's grid (bodies/stage/PinnedLoop STAGE_GRID), copied so this
 *  chunk does not pull in the pinned stage. */
const GRID = 'grid grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] items-start gap-x-14 xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:gap-x-12';
/** The shown pane fades in on top (--dur-slow); the one it replaces stays
 *  whole under it until it is in, then goes, so the frame never dims. */
const ON = 'visible z-1 opacity-100 [transition:opacity_var(--dur-slow)_var(--ease-out),visibility_0s]';
const OFF = 'invisible opacity-0 [transition:opacity_0s_linear_var(--dur-slow),visibility_0s_linear_var(--dur-slow)]';
/** The pane's height, and the list's: the two columns end level. */
const TALL = 'h-[640px]';
/** The whole row is the target and carries the focus ring (as the rail's). */
const ROW = cn(
  'group relative flex w-full cursor-pointer touch-manipulation flex-col border-0 bg-transparent p-0 text-left outline-none',
  "after:absolute after:inset-x-[-12px] after:inset-y-[-8px] after:rounded-lg after:content-['']",
  'focus-visible:after:outline-2 focus-visible:after:outline-offset-0 focus-visible:after:outline-brand-forest focus-visible:after:[outline-style:solid]',
  '[@media(hover:hover)]:hover:[&_[data-part="name"]]:text-moss-700',
);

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
  const { shown, onReady } = useShownPane(active, TOOLS.length);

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
    <div className={GRID} data-testid="more-a-tabs">
      <div ref={list} role="tablist" aria-orientation="vertical" aria-label="Tools" onKeyDown={onKeyDown} className={cn(TALL, 'flex flex-col justify-between py-2')}>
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
              className={ROW}
            >
              <ToolText tool={tool} on={on} />
              <ToolRule on={on} className="mt-3.5 w-full" />
            </button>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <div className={cn(TALL, 'relative')}>
          {TOOLS.map((tool, i) => {
            const on = i === shown;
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
                inert={!on}
                className={cn('absolute inset-0 rounded-xl motion-reduce:transition-none', on ? ON : OFF)}
              >
                {visited.has(tool.key) && <ToolPane tool={tool.key} keys={on && inPane && tool.key === 'cards'} onReady={onReady[i]} />}
              </div>
            );
          })}
        </div>
        <p className="m-0 text-base leading-[1.45] text-moss-700">{SCOPE_LINE}</p>
      </div>
    </div>
  );
}
