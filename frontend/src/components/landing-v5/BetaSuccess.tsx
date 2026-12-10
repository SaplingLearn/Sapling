'use client';

/**
 * The beta dialog's success panel: it takes the form's place, so the
 * dialog keeps its size and the panel beside it instead of collapsing to a
 * one-line card. A pill, the heading, the address we will write to, and
 * what happens next (the same steps /pending shows, from
 * components/waitlist). The button takes focus when the panel appears and
 * is described by the message, so a screen reader hears both. On a short
 * phone the drawing is left out so the button is on screen when it takes
 * focus. It rises into the form's place on the design system's `fadeUp`,
 * and its steps follow one after another.
 */

import { motion } from 'framer-motion';
import { forwardRef, useId } from 'react';

import { PRIMARY_BUTTON, StatusPill, WaitlistSteps } from '@/components/waitlist/WaitlistParts';
import { WaitlistConstellation } from '@/components/waitlist/WaitlistConstellation';
import { useMotionPresets } from '@/lib/motion';

export const BetaSuccess = forwardRef<HTMLButtonElement, { labelId: string; email: string; onClose: () => void }>(
  function BetaSuccess({ labelId, email, onClose }, closeRef) {
    const messageId = useId();
    const stepsId = useId();
    const address = email.trim();
    const { fadeUp } = useMotionPresets();
    return (
      <motion.div data-testid="beta-success" {...fadeUp} className="flex flex-1 flex-col gap-5">
        {/* on a phone the drawing sits above the heading, unless the screen is too
            short for it and the steps (then the button would start out of view) */}
        <WaitlistConstellation className="aspect-[2/1] rounded-md bg-leaf-50 sm:hidden [@media(max-height:720px)]:hidden" />
        <StatusPill icon="check">Added just now</StatusPill>
        <div className="flex flex-col gap-3">
          <h1 id={labelId} className="ld-beta-title m-0 font-display text-5xl font-semibold leading-tight tracking-tight text-moss-900 sm:text-6xl">
            You&apos;re on the waitlist
          </h1>
          <p id={messageId} className="m-0 text-lg leading-relaxed text-moss-700">
            {address ? (
              <>
                We&apos;ll email <strong className="font-semibold text-moss-900 break-all">{address}</strong> when your spot opens.
              </>
            ) : (
              <>We&apos;ll email you when your spot opens.</>
            )}
          </p>
        </div>
        <WaitlistSteps titleId={stepsId} />
        <div className="pt-2">
          <button
            ref={closeRef}
            type="button"
            data-testid="beta-success-close"
            aria-describedby={messageId}
            onClick={onClose}
            className={PRIMARY_BUTTON}
          >
            Back to Sapling
          </button>
        </div>
      </motion.div>
    );
  },
);
