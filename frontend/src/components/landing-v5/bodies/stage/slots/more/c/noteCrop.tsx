'use client';

/**
 * The note crop (its own chunk): the notetaker's "Linked concepts" card
 * (notetaker/LinkedConceptsCard) on a lecture note about Eigenvalues, each
 * concept with its mastery as the notetaker shows it, Eigenvalues where Grow
 * left it (lib/landing/slots/more-c/study), in the section's one mastery
 * palette (./palette).
 */
import { useMemo } from 'react';
import { LinkedConceptsCard } from '@/components/notetaker/LinkedConceptsCard';
import { noteConcepts } from '@/lib/landing/slots/more-c/study';
import { useThreadMastery } from '@/lib/landing/thread';
import { ONE_PALETTE } from './palette';

const still = () => {};

export function NoteCrop() {
  const store = useThreadMastery();
  const concepts = useMemo(() => noteConcepts(store), [store]);
  return (
    <div className="flex-1 overflow-hidden bg-bg p-6 max-sm:p-4" style={ONE_PALETTE}>
      {/* Never narrower than the notetaker's own detail rail (280 px): a
          phone narrower than that cuts the card at the frame's edge. */}
      <div className="min-w-[280px]">
        <LinkedConceptsCard concepts={concepts} onUnlink={still} onOpenPicker={still} />
      </div>
    </div>
  );
}
