/**
 * A tool's row, as the index's tabs and the phone's disclosures both set it:
 * the study loop's rail above in the same type (bodies/stage/stepType), so
 * the index reads as the loop's sibling: the name at the rail's 24 px, the
 * line at its line size, and under them the rail's underline, filled from
 * the left for the chosen tool (one transform; reduced motion: no travel).
 *
 * Contrast on the page's ground: a name not chosen is moss-500, held at
 * 24 px at every width so it is large text (as the rail's); every line is
 * moss-700 or darker.
 */
import { cn } from '@/lib/cn';
import { STEP_LINE, STEP_NAME } from '../../../stepType';
import type { Tool } from './tools';

const NAME = cn(STEP_NAME, 'block text-[length:1.5rem] [transition:color_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none');
const LINE = cn(STEP_LINE, 'mt-1 block pl-0 [transition:color_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none');
const FILL =
  'block h-full origin-left bg-brand-forest [transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none';

export function ToolText({ tool, on }: { tool: Tool; on: boolean }) {
  return (
    <>
      <span data-part="name" className={cn(NAME, on ? 'text-moss-900' : 'text-moss-500')}>
        {tool.name}
      </span>
      <span className={cn(LINE, on ? 'text-moss-900' : 'text-moss-700')}>{tool.line}</span>
    </>
  );
}

/** The rail's underline under a row: a track, filled while the tool is the
 *  chosen one. */
export function ToolRule({ on, className }: { on: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn('block h-0.5 overflow-hidden rounded-full bg-moss-200/70', className)}>
      <span data-testid="more-a-fill" data-on={on} className={cn(FILL, on ? '[transform:scaleX(1)]' : '[transform:scaleX(0)]')} />
    </span>
  );
}
