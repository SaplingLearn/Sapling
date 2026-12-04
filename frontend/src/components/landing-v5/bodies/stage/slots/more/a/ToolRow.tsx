'use client';

/**
 * One row of the index: the tool's name at display size and its one line,
 * on a hairline rule, and under them, when the row is open, the tool's live
 * pane (ToolPane) at its own height.
 *
 * The row is a disclosure (the accordion pattern): its heading holds a
 * button with aria-expanded and aria-controls, and the whole row is the
 * button's target and carries its focus ring (as the loop's rail does). The
 * button stays where it is whether the row is open or not, so focus is
 * never lost when a pane closes. The flashcards' pane takes focus itself
 * (it is where their keys are pressed).
 *
 * Craft from the rail, at display size: the number in its circle (filled
 * when open), the name, the line beside it (under it on a phone), and a
 * forest marker that draws along the open row's rule. An opening pane is
 * uncovered from its top (clip-path) while its contents fade in after it;
 * closing is at once. Transform, clip and opacity only, on the motion
 * tokens; reduced motion: no transitions.
 */
import { useState, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { STEP_NUMBER } from '../../../stepType';
import { ToolPane } from './ToolPane';
import type { Tool } from './tools';

const HEAD =
  'relative grid grid-cols-[minmax(0,_1fr)_auto] items-center gap-x-6 gap-y-1.5 py-[clamp(18px,_2.6svh,_30px)] md:grid-cols-[minmax(0,_5fr)_minmax(0,_6fr)_auto]';
const BUTTON = cn(
  'flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 text-left outline-none',
  "after:absolute after:inset-x-[-12px] after:inset-y-1 after:rounded-lg after:content-['']",
  'focus-visible:after:outline-2 focus-visible:after:outline-offset-0 focus-visible:after:outline-brand-forest focus-visible:after:[outline-style:solid]',
);
const NAME =
  'font-display text-[length:clamp(1.75rem,_3.1vw,_2.625rem)] font-semibold leading-[1.1] tracking-[-0.015em] [transition:color_var(--dur)_var(--ease-out)] motion-reduce:transition-none';
const LINE =
  'col-span-full row-start-2 m-0 pl-12 text-[length:clamp(15px,_1.15vw,_17px)] leading-[1.5] text-pretty [transition:color_var(--dur)_var(--ease-out)] md:col-span-1 md:col-start-2 md:row-start-1 md:pl-0 motion-reduce:transition-none';
const MARKER =
  'pointer-events-none absolute inset-x-0 -top-px h-0.5 origin-left bg-brand-forest [transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none';
const CHEVRON = 'col-start-2 row-start-1 h-5 w-5 [transition:transform_var(--dur)_var(--ease-out)] md:col-start-3 motion-reduce:transition-none';
/** The pane is uncovered from its top (its shadow kept), then its contents
 *  fade in. A pane shown after being hidden starts from these again. */
const UNCOVER =
  '[clip-path:inset(-16px)] [transition:clip-path_var(--dur-slow)_var(--ease-out)] starting:[clip-path:inset(-16px_-16px_100%_-16px)] motion-reduce:transition-none';
const FADE_IN = '[transition:opacity_var(--dur-slow)_var(--ease-out)_var(--dur-fast)] starting:opacity-0 motion-reduce:transition-none';

export interface ToolRowProps {
  tool: Tool;
  index: number;
  /** The visitor's choice (the button's state). */
  open: boolean;
  /** The pane is drawn open (it can lag `open` while its chunk arrives). */
  shown: boolean;
  /** The pane has been asked for once, so it is mounted (and kept). */
  visited: boolean;
  phone: boolean;
  id: (part: 'head' | 'pane' | 'line') => string;
  headerRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
  onKey: (e: KeyboardEvent<HTMLButtonElement>) => void;
  onWarm: () => void;
  onReady: () => void;
  /** Mount the pane at once when asked for (every row but the one open on
   *  arrival, which mounts as it nears the screen). */
  eager: boolean;
}

export function ToolRow({ tool, index, open, shown, visited, phone, id, headerRef, onToggle, onKey, onWarm, onReady, eager }: ToolRowProps) {
  const [inPane, setInPane] = useState(false);
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInPane(false);
  };
  return (
    <li className="relative border-t border-moss-200 last:border-b" data-open={open}>
      <span aria-hidden className={cn(MARKER, open ? 'scale-x-100' : 'scale-x-0')} />
      <div className={HEAD}>
        <h3 className="m-0">
          <button
            ref={headerRef}
            type="button"
            id={id('head')}
            aria-expanded={open}
            aria-controls={id('pane')}
            aria-describedby={id('line')}
            data-testid={`more-a-row-${tool.key}`}
            onClick={onToggle}
            onKeyDown={onKey}
            onPointerEnter={onWarm}
            onPointerDown={onWarm}
            onFocus={onWarm}
            className={cn(BUTTON, 'group')}
          >
            <span
              aria-hidden
              className={cn(
                STEP_NUMBER,
                'h-8 w-8 [transition:background-color_var(--dur)_var(--ease-out),color_var(--dur)_var(--ease-out),border-color_var(--dur)_var(--ease-out)] motion-reduce:transition-none',
                open ? 'border-moss-900 bg-moss-900 text-white' : 'border-moss-200 bg-transparent text-moss-700',
              )}
            >
              {index + 1}
            </span>
            <span className={cn(NAME, open ? 'text-moss-900' : 'text-moss-700 [@media(hover:hover)]:group-hover:text-moss-900')}>{tool.name}</span>
          </button>
        </h3>
        <p id={id('line')} className={cn(LINE, open ? 'text-moss-900' : 'text-moss-700')}>
          {tool.line}
        </p>
        <svg aria-hidden viewBox="0 0 20 20" fill="none" className={cn(CHEVRON, open ? 'rotate-180 text-moss-900' : 'text-moss-700')}>
          <path d="M5 7.5 10 12.5 15 7.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div
        id={id('pane')}
        role="region"
        aria-labelledby={id('head')}
        hidden={!shown}
        tabIndex={tool.key === 'cards' ? 0 : undefined}
        aria-keyshortcuts={tool.key === 'cards' && !phone ? 'Space 1 2 3' : undefined}
        onFocus={() => setInPane(true)}
        onBlur={onBlur}
        data-testid={`more-a-pane-${tool.key}`}
        className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
      >
        {visited && (
          <div className={cn(UNCOVER, 'mb-[clamp(24px,_3.6svh,_44px)]')}>
            <div className={FADE_IN}>
              <ToolPane tool={tool.key} phone={phone} keys={shown && inPane && tool.key === 'cards'} onReady={onReady} eager={eager} />
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
