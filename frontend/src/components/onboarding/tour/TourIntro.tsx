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
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg border border-border bg-bg-panel p-6 shadow-lg">
        <div className="mb-5 inline-flex rounded-md bg-sap-100 px-3 py-2">
          <SaplingWordmark width={110} decorative />
        </div>
        <h2 id={titleId} className="font-serif text-2xl font-semibold">
          Welcome to Sapling{firstName && `, ${firstName}`}
        </h2>
        <p id={descriptionId} className="mt-2 text-base text-text-dim">
          {replay ? "Take a quick look around Sapling." : "New to Sapling? Start with this quick tour to learn your way around."}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="primary" data-testid="product-tour-start" onClick={onStart}>Start tour</Button>
          <Button variant="link" data-testid="product-tour-intro-skip" onClick={onSkip}>Skip for now</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
