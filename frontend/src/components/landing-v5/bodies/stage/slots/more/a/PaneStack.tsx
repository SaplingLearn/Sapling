'use client';

/**
 * The index's one pane: a single frame surface (the kit's FRAME_SURFACE)
 * that stays put while its contents change. Every tool's panel is in it;
 * the shown one is in view, the others are hidden and inert.
 *
 * A swap is sequential, so two tools' contents never show through each
 * other: the old contents fade out (--dur-fast), then the new fade in
 * (--dur-slow), opacity only. A tool picked for the first time is shown
 * once it has been drawn (useShownPane), so the surface never shows empty
 * in the middle of a swap. Wide, the panels are stacked in a fixed box
 * (nothing on the page moves); on a phone the shown panel is in the flow at
 * its own height and the others are not drawn (the old one goes at once,
 * the new fades in). Reduced motion: every swap is instant.
 *
 * A panel mounts the first time its tool is picked and is kept after, so a
 * flashcard review half done is where it was on the way back.
 */
import { useState, type FocusEvent } from 'react';
import { FRAME_SURFACE } from '@/components/landing-v5/kit/ProductFrame';
import { cn } from '@/lib/cn';
import { ToolPane } from './ToolPane';
import { TOOLS, type ToolKey } from './tools';

const WIDE_ON = 'visible opacity-100 [transition:opacity_var(--dur-slow)_var(--ease-out)_var(--dur-fast),visibility_0s]';
const WIDE_OFF = 'invisible opacity-0 [transition:opacity_var(--dur-fast)_var(--ease-out),visibility_0s_linear_var(--dur-fast)]';
const PHONE_ON = 'block opacity-100 [transition:opacity_var(--dur-slow)_var(--ease-out)] starting:opacity-0';
/** The fixed box, wide: tall enough for a month of six weeks, short enough
 *  that the statement, the tabs and the pane fit a 1288 x 800 window. */
export const PANE_HEIGHT = 'h-[clamp(540px,_calc(100svh_-_260px),_640px)]';

/** Panels whose first focusable thing is not at their top take focus
 *  themselves (the tabs pattern): all but the predictor, whose first
 *  control is its first slider. The flashcards' panel is where their keys
 *  are pressed. */
const focusable = (key: ToolKey) => key !== 'grades';

export interface PaneStackProps {
  shown: number;
  visited: ReadonlySet<ToolKey>;
  phone: boolean;
  onReady: readonly (() => void)[];
  id: (part: 'tab' | 'panel', key: ToolKey) => string;
}

export function PaneStack({ shown, visited, phone, onReady, id }: PaneStackProps) {
  const [inPane, setInPane] = useState(false);
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInPane(false);
  };
  return (
    <div className={cn(FRAME_SURFACE, 'relative overflow-hidden', !phone && PANE_HEIGHT)} data-testid="more-a-pane">
      {TOOLS.map((tool, i) => {
        const on = i === shown;
        const look = phone ? (on ? PHONE_ON : 'hidden') : cn('absolute inset-0', on ? WIDE_ON : WIDE_OFF);
        return (
          <div
            key={tool.key}
            role="tabpanel"
            id={id('panel', tool.key)}
            aria-labelledby={id('tab', tool.key)}
            tabIndex={focusable(tool.key) ? 0 : undefined}
            aria-keyshortcuts={tool.key === 'cards' && !phone ? 'Space 1 2 3' : undefined}
            onFocus={() => setInPane(true)}
            onBlur={onBlur}
            inert={!on}
            data-on={on}
            className={cn(look, 'rounded-xl outline-offset-[-3px] motion-reduce:transition-none')}
          >
            {visited.has(tool.key) && (
              <ToolPane
                tool={tool.key}
                phone={phone}
                keys={on && inPane && tool.key === 'cards'}
                onReady={onReady[i]}
                eager={i !== 0}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
