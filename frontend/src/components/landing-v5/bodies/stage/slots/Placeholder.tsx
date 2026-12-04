'use client';

/** A variant not built yet: one quiet line where it will stand. */
import { WRAP } from '../../../kit';
import { cn } from '@/lib/cn';

export function Placeholder({ name }: { name: string }) {
  return (
    <section className={cn(WRAP, 'py-24')} aria-label={name}>
      <p className="m-0 font-sans text-md text-moss-700">{name}: not built yet.</p>
    </section>
  );
}
