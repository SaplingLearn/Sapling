/**
 * A tool's name and line, as the index's rows and the phone's disclosures
 * both set them: the name on the page's display face at the size the old
 * index's rows used, the line at the page's sentence size. The chosen tool's
 * name is the darkest ink; both stay AA on the page's ground.
 */
import { cn } from '@/lib/cn';
import type { Tool } from './tools';

const NAME = 'block font-display text-[length:clamp(1.25rem,_1.6vw,_1.5rem)] font-semibold leading-[1.2] tracking-[-0.01em]';
const LINE = 'block text-[length:clamp(15px,_1.1vw,_17px)] leading-[1.45] text-moss-700 text-pretty';

export function ToolText({ tool, on }: { tool: Tool; on: boolean }) {
  return (
    <>
      <span className={cn(NAME, on ? 'text-moss-900' : 'text-moss-700')}>{tool.name}</span>
      <span className={cn(LINE, 'mt-1')}>{tool.line}</span>
    </>
  );
}
