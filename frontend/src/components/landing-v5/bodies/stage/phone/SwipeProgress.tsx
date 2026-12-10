'use client';

/**
 * Where the visitor is in the five steps, in place of a row of step chips:
 * "Step 3 of 5 · Check", five bars that fill as the steps go by (each one a
 * 44 px tap target that jumps to its step), and back and next arrows for a
 * visitor who would rather tap than swipe.
 */
import { cn } from '@/lib/cn';

export interface SwipeProgressProps {
  names: readonly string[];
  active: number;
  onPick: (i: number) => void;
  /** The deck the bars move (its id). */
  controls: string;
}

function Arrow({ dir, disabled, onClick }: { dir: 'back' | 'next'; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={dir === 'back' ? 'Previous step' : 'Next step'}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-moss-200 bg-bg text-moss-900 disabled:cursor-default disabled:text-moss-300"
    >
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir === 'back' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
      </svg>
    </button>
  );
}

export function SwipeProgress({ names, active, onPick, controls }: SwipeProgressProps) {
  const last = names.length - 1;
  return (
    <div className="px-6">
      <div className="flex items-center gap-3">
        <p className="m-0 font-sans text-lg font-semibold text-moss-900" aria-live="polite">
          Step {active + 1} of {names.length}
          <span className="font-medium text-moss-500"> · {names[active]}</span>
        </p>
        <div className="ml-auto flex gap-2">
          <Arrow dir="back" disabled={active === 0} onClick={() => onPick(active - 1)} />
          <Arrow dir="next" disabled={active === last} onClick={() => onPick(active + 1)} />
        </div>
      </div>
      <div className="mt-1 flex gap-1.5" data-testid="phone-steps-progress">
        {names.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-label={`Step ${i + 1}: ${name}`}
            aria-current={i === active ? 'step' : undefined}
            aria-controls={controls}
            onClick={() => onPick(i)}
            className="flex h-11 flex-1 cursor-pointer items-center border-0 bg-transparent p-0"
          >
            <span
              className={cn(
                'block h-1 w-full rounded-full [transition:background-color_var(--dur-slow)_var(--ease-out)]',
                i < active && 'bg-brand-forest',
                i === active && 'bg-moss-900',
                i > active && 'bg-moss-200',
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
