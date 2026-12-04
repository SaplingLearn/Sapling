/**
 * A stop's mark on the term's rule: a ring that is always there, the fill
 * (a stop passed or shown) and the shown stop's halo over it. Only the fill
 * and the halo move, by opacity and scale, `delay` ms after a pick (when
 * the line reaches the mark); the ring changes colour on hover at once.
 */
import { cn } from '@/lib/cn';

const MOVE = '[transition:opacity_var(--dur)_var(--ease-out),transform_var(--dur)_var(--ease-out)] motion-reduce:transition-none';

export function Mark({ filled, current, delay = 0, className }: { filled: boolean; current: boolean; delay?: number; className?: string }) {
  const wait = { transitionDelay: `${delay}ms` };
  return (
    <span aria-hidden className={cn('absolute h-4 w-4', className)}>
      <span className={cn('absolute -inset-1 rounded-full bg-moss-200', MOVE, current ? 'scale-100 opacity-100' : 'scale-50 opacity-0')} style={wait} />
      <span className="absolute inset-0 rounded-full border-2 border-moss-300 bg-bg group-hover:border-moss-700" />
      <span className={cn('absolute inset-0 rounded-full bg-moss-900', MOVE, filled ? 'scale-100 opacity-100' : 'scale-50 opacity-0')} style={wait} />
    </span>
  );
}
