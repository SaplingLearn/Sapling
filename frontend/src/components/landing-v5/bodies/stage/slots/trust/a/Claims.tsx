/**
 * The band's three claims, as a description list: the fear each answers
 * (Graded work, Classmates, Your call), then the one sentence the code backs
 * (lib/landing/slots/trust-a/guardrails, where each is sourced). Hairlines
 * between them, on the dark panel; text from tokens, each AA on leaf-800.
 */
import { SENTENCE } from '../../../../../kit';
import { CLAIMS } from '@/lib/landing/slots/trust-a/guardrails';
import { cn } from '@/lib/cn';

export function Claims({ className }: { className?: string }) {
  return (
    <dl className={cn('m-0 w-full max-w-[44ch] border-b border-brand-forest-bright', className)} data-testid="guardrails-claims">
      {CLAIMS.map((c) => (
        <div key={c.term} className="flex flex-col gap-1.5 border-t border-brand-forest-bright py-5 max-sm:py-4">
          <dt className="font-sans text-lg font-semibold leading-[1.3] text-moss-25">{c.term}</dt>
          <dd className={cn(SENTENCE, 'm-0 text-leaf-100')}>{c.text}</dd>
        </div>
      ))}
    </dl>
  );
}
