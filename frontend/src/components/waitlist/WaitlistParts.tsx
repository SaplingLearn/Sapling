'use client';

/**
 * The pieces both waitlist screens are built from: the landing page's beta
 * dialog (components/landing-v5/BetaModal.tsx) and /pending. One look for
 * both, on the public pages' moss and leaf tokens (light on every theme,
 * like the rest of the public site), so the dialog and the page read as
 * the same product. The words come from lib/landing/waitlist.ts.
 */

import { cn } from '@/lib/cn';
import { WAITLIST_PERKS, WAITLIST_STEPS } from '@/lib/landing/waitlist';

/** A small-caps label above a heading or a list. */
export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn('m-0 text-xs font-semibold uppercase tracking-widest text-leaf-800', className)}>{children}</p>
  );
}

/** A pill above the heading that says where they stand. */
export function StatusPill({
  tone = 'leaf',
  icon,
  children,
  className,
  ...rest
}: {
  tone?: 'leaf' | 'moss';
  icon?: 'check' | 'clock' | 'spinner';
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        'm-0 inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-sm font-semibold',
        tone === 'leaf' ? 'bg-leaf-100 text-leaf-800' : 'bg-moss-50 text-moss-700',
        className,
      )}
      {...rest}
    >
      {icon === 'check' && <CheckIcon className="size-3.5" />}
      {icon === 'clock' && <ClockIcon className="size-3.5" />}
      {icon === 'spinner' && <Spinner className="size-3.5" />}
      {children}
    </p>
  );
}

export function CheckIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className}>
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className}>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A busy indicator; the global reduced-motion reset stops it turning. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cn('animate-spin', className)}>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The one strong button on a waitlist screen. */
export const PRIMARY_BUTTON = cn(
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border-0 bg-brand-forest px-6',
  'font-sans text-base font-semibold text-white shadow-md transition-colors duration-200',
  'cursor-pointer hover:bg-brand-forest-hover disabled:cursor-default disabled:bg-moss-500',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf-500',
);

/** A quiet text action under the primary one. */
export const QUIET_BUTTON = cn(
  'inline-flex items-center justify-center rounded-md border-0 bg-transparent px-3 py-2 font-sans text-md font-medium',
  'cursor-pointer text-moss-500 underline-offset-4 transition-colors duration-200 hover:text-moss-900 hover:underline',
);

/** The perks of being on the list: a dot, a title and one line each. */
export function WaitlistPerks({ className }: { className?: string }) {
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-4 p-0', className)}>
      {WAITLIST_PERKS.map(({ dot, title, body }) => (
        <li key={title} className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: dot }} />
          <span className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-moss-900">{title}</span>
            <span className="text-md leading-normal text-moss-700">{body}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What happens next, as three steps: the first done (they are on the list),
 * the other two still to come.
 */
export function WaitlistSteps({ className, titleId }: { className?: string; titleId: string }) {
  return (
    <section aria-labelledby={titleId} className={cn('flex flex-col gap-3', className)}>
      <Eyebrow className="text-moss-500">
        <span id={titleId}>What happens next</span>
      </Eyebrow>
      <ol className="m-0 flex list-none flex-col p-0">
        {WAITLIST_STEPS.map(({ title, body }, i) => {
          const done = i === 0;
          const last = i === WAITLIST_STEPS.length - 1;
          return (
            <li key={title} className="relative flex gap-3.5 pb-4 last:pb-0">
              {!last && <span aria-hidden="true" className="absolute top-7 bottom-1 left-3 w-px bg-moss-100" />}
              <span
                aria-hidden="true"
                className={cn(
                  'relative flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  done ? 'bg-brand-forest text-white' : 'border border-moss-200 bg-white text-moss-500',
                )}
              >
                {done ? <CheckIcon className="size-3.5" /> : i + 1}
              </span>
              <span className="flex flex-col gap-0.5 pt-0.5">
                <span className="text-base font-semibold text-moss-900">
                  {done && <span className="sr-only">Done: </span>}
                  {title}
                </span>
                <span className="text-md leading-normal text-moss-700">{body}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
