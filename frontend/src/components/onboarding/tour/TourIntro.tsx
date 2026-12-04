"use client";

import { useId } from "react";
import { createPortal } from "react-dom";
import { useOverlayBehaviour } from "@/components/Dialog";
import { HeroCard } from "@/components/marketing/HeroCard";
import { SaplingWordmark } from "@/components/SaplingWordmark";
import { Button } from "@/components/ui/Button";

export function TourIntro({ firstName, replay, onStart, onSkip }: {
  firstName?: string;
  replay: boolean;
  onStart: () => void;
  onSkip: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const { mounted, panelRef, onKeyDown } = useOverlayBehaviour({ open: true, dismissible: false, onClose: onSkip });
  if (!mounted) return null;

  return createPortal(
    // eslint-disable-next-line no-restricted-syntax -- useOverlayBehaviour supplies the focus trap and scroll lock.
    <div className="fixed inset-0 z-[2000] grid place-items-center bg-ink-900/60 p-4" onKeyDown={onKeyDown}>
      <HeroCard ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-[30px]! px-7 py-8 text-center sm:px-10 sm:py-10">
        <div className="mb-5 flex justify-center">
          <SaplingWordmark width={110} decorative />
        </div>
        <h2 id={titleId} className="font-serif text-3xl font-bold leading-tight text-balance text-text sm:text-4xl">
          Welcome to Sapling{firstName && `, ${firstName}`}
        </h2>
        <p id={descriptionId} className="mt-3 text-base leading-relaxed text-text-dim">
          {replay ? "Take another look around." : "Take a quick tour to get your bearings."}
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Button variant="primary" className="min-h-11 justify-center" data-testid="product-tour-start" onClick={onStart}>Start tour</Button>
          <Button variant="link" className="min-h-11 justify-center" data-testid="product-tour-intro-skip" onClick={onSkip}>Skip for now</Button>
        </div>
      </HeroCard>
    </div>,
    document.body,
  );
}
