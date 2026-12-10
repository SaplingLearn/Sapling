'use client';

/**
 * The last thing on the page: the largest words on it, one sentence of beta
 * terms (the FAQ's own: free during the beta, and a say in what gets built),
 * and one button, on the page's plain ground. The tree is the hero's alone,
 * so it is not here again.
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui';
import { LandingSection, type SectionSpacing } from './LandingSection';

export interface EndingProps {
  onBeta: () => void;
  /** The page's label when it imposes one ("Sign up" under open access);
   *  otherwise "Join the beta". */
  ctaLabel?: string;
  id?: string;
  statement?: ReactNode;
  sentence?: ReactNode;
  /** Default tight. */
  spacing?: SectionSpacing;
  /** The copy's entrance (default true). */
  entrance?: boolean;
}

export const BETA_TERMS = 'Free during the beta, with a say in what we build next.';

export function Ending({
  onBeta,
  ctaLabel,
  id = 'cta',
  statement = 'Ready to start growing?',
  sentence = BETA_TERMS,
  spacing = 'tight',
  entrance = true,
}: EndingProps) {
  return (
    <LandingSection
      id={id}
      statement={statement}
      sentence={sentence}
      layout="centred"
      step="d1"
      spacing={spacing}
      entrance={entrance}
      after={
        <Button variant="primary" size="xl" onClick={onBeta} data-testid="final-cta" className="max-sm:w-full">
          {ctaLabel ?? 'Join the beta'}
        </Button>
      }
    />
  );
}
