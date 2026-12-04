'use client';

/**
 * The tour's one Pause / Play button (WCAG 2.2.2): round, a hairline ring,
 * the glyph in moss-900. It only exists while autoplay can exist (not under
 * reduced motion). The tour shows it in one place per layout: beside the
 * tabs on a wide screen, beside the sentence under the frame on a phone,
 * where the tabs take the whole width (`className` says which).
 */
import { cn } from '@/lib/cn';
import type { Autoplay } from './useAutoplay';

function PlayGlyph({ playing }: { playing: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-current">
      {playing ? (
        <>
          <rect x="2" y="1.5" width="2.6" height="9" rx="0.8" />
          <rect x="7.4" y="1.5" width="2.6" height="9" rx="0.8" />
        </>
      ) : (
        <path d="M3 1.8v8.4a.6.6 0 0 0 .9.5l7-4.2a.6.6 0 0 0 0-1L3.9 1.3A.6.6 0 0 0 3 1.8Z" />
      )}
    </svg>
  );
}

export function AutoplayButton({ autoplay, controls, className }: { autoplay: Autoplay; controls: string; className?: string }) {
  if (!autoplay.available) return null;
  const label = autoplay.playing ? 'Pause autoplay' : 'Play autoplay';
  return (
    <button
      type="button"
      data-autoplay-toggle
      aria-controls={controls}
      aria-label={label}
      title={label}
      onClick={autoplay.toggle}
      className={cn(
        'grid size-9 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-full border border-solid border-moss-200 bg-transparent p-0 text-moss-900 max-sm:size-11',
        '[transition:background-color_var(--dur-fast)_var(--ease-out),scale_var(--dur-fast)_var(--ease-out)] hover:bg-moss-50 active:scale-[0.94] active:bg-moss-100',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
        className,
      )}
    >
      <PlayGlyph playing={autoplay.playing} />
    </button>
  );
}
