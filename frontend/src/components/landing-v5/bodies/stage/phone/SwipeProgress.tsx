'use client';

/**
 * Where the visitor is in the five steps: five lines over the cards that
 * fill as the steps go by, the current one darkest. Each line is a 44 px
 * tap target that jumps to its step. Nothing else is drawn (no chips, no
 * arrows): each card's own heading says what the step is, and the step's
 * name is read out to screen readers as it changes.
 */
import { cn } from '@/lib/cn';

export interface SwipeProgressProps {
  names: readonly string[];
  active: number;
  onPick: (i: number) => void;
  /** The deck the lines move (its id). */
  controls: string;
}

export function SwipeProgress({ names, active, onPick, controls }: SwipeProgressProps) {
  return (
    <div className="px-6">
      <p className="sr-only" aria-live="polite">
        Step {active + 1} of {names.length}: {names[active]}
      </p>
      <div className="flex gap-1.5" data-testid="phone-steps-progress">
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
