"use client";

import { useId } from "react";
import { createPortal } from "react-dom";
import { useOverlayBehaviour } from "@/components/Dialog";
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
    <div className="fixed inset-0 z-[2000] grid place-items-center bg-bg/90 p-4" onKeyDown={onKeyDown}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-border bg-bg-panel px-6 py-8 text-center shadow-lg sm:px-10 sm:py-10">
        <div className="mb-6 flex justify-center">
          <SaplingWordmark width={110} decorative />
        </div>
        <h2 id={titleId} className="font-serif text-3xl font-semibold text-balance">
          Welcome to Sapling{firstName && `, ${firstName}`}
        </h2>
        <p id={descriptionId} className="mx-auto mt-3 max-w-[32ch] text-base leading-relaxed text-text-dim text-pretty">
          {replay ? "Take a quick look around Sapling." : "Start with this quick tour to learn your way around."}
        </p>
        <div className="mx-auto mt-7 flex max-w-60 flex-col gap-2">
          <Button variant="primary" className="min-h-11 justify-center" data-testid="product-tour-start" onClick={onStart}>Start tour</Button>
          <Button variant="link" className="min-h-11 justify-center" data-testid="product-tour-intro-skip" onClick={onSkip}>Skip for now</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
