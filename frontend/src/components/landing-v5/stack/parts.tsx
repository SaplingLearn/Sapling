'use client';

/**
 * The type every section of the stacked landing page shares, so the page
 * reads as one voice and says little: a one- or two-word label, a short
 * two-tone statement, one sentence.
 */
import { useRef, type ReactNode } from 'react';
import { FadeIn } from '@/components/landing/anim';
import { cn } from '@/lib/cn';
import { Words, useArrival, wordCount } from './motion';

/** Side gutter (the nav's and the hero's) and the page's measure. */
export const WRAP = 'mx-auto w-full max-w-[1240px] px-[max(4.2vw,_22px)]';
/** The air above and below a section. */
export const SECTION_Y = 'py-[clamp(80px,_13vh,_160px)]';

/**
 * A two-tone statement whose words rise into place the first time it is
 * scrolled to: `lead` in ink, then `accent` in green italic. `beside` is the
 * size for a statement that stands beside its piece, in a narrower column:
 * smaller, and the accent takes its own line, so the turn of the sentence
 * is where the line turns.
 */
export function Headline({ lead, accent, beside = false }: { lead: string; accent: string; beside?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useArrival(ref);
  return (
    <h2
      ref={ref}
      className={cn(
        'group/arrive m-0 font-display font-semibold tracking-[-0.02em] text-moss-900',
        beside
          ? 'text-[length:clamp(2.25rem,_4vw,_3.6rem)] leading-[1.06]'
          : 'text-[length:clamp(2.5rem,_5.6vw,_5rem)] leading-[1.03] text-balance',
      )}
    >
      <Words text={lead} />
      <em className={cn('text-brand-forest', beside && 'block')}>
        <Words text={accent} from={wordCount(lead)} />
      </em>
    </h2>
  );
}

/**
 * What a section says: what the piece is, the statement, and one sentence.
 * Nothing else. `centered` is for a section whose piece sits under the
 * words; otherwise the words stand beside it.
 */
export function Copy({
  label,
  lead,
  accent,
  children,
  centered = false,
}: {
  label: string;
  lead: string;
  accent: string;
  /** The one sentence. */
  children: ReactNode;
  centered?: boolean;
}) {
  return (
    <div className={cn('flex flex-col gap-5', centered && 'items-center text-center')}>
      <FadeIn>
        <p className="m-0 font-sans text-sm font-semibold uppercase tracking-[0.16em] text-brand-forest">{label}</p>
      </FadeIn>
      <Headline lead={lead} accent={accent} beside={!centered} />
      <FadeIn delay={240}>
        <p className={cn('m-0 text-[length:clamp(17px,_1.3vw,_20px)] leading-[1.55] text-moss-700 text-pretty', centered ? 'max-w-[40ch]' : 'max-w-[32ch]')}>
          {children}
        </p>
      </FadeIn>
    </div>
  );
}
