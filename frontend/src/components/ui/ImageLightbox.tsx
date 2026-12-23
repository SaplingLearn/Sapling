"use client";
// An image at full size, over everything.
//
// Thumbnails in this app are `object-cover`, so they are cropped: of a
// screenshot of text the student sees a corner and cannot read a word of it.
// This shows the same bytes `object-contain` instead — the whole frame, at the
// largest size the viewport allows — which for a photographed worksheet is the
// difference between a decoration and the thing itself.
//
// The overlay mechanics (portal readiness, scroll lock, focus trap and
// restore, Escape) are `Dialog`'s `useOverlayBehaviour`, not a second
// implementation of them. The arrow keys are this overlay's own: a group of
// images is meant to be stepped through, which a dialog has no opinion about.
import React, { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { useOverlayBehaviour } from "../Dialog";
import { Icon } from "../Icon";

/** One image the lightbox can show: where to read it, and what to call it. */
export type LightboxImage = { src: string; alt: string };

const BTN = cn(
  "absolute z-10 grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-black/55",
  "p-0 text-white transition-colors duration-(--dur-fast) hover:bg-black/80",
);

export function ImageLightbox({ images, index, onIndex, onClose }: {
  images: readonly LightboxImage[];
  index: number;
  onIndex: (next: number) => void;
  onClose: () => void;
}) {
  const { mounted, visible, panelRef, onKeyDown } = useOverlayBehaviour({ open: true, onClose });
  const many = images.length > 1;
  const step = (by: number) => onIndex((index + by + images.length) % images.length);
  const shown = images[index];
  if (!mounted || !shown) return null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={shown.alt} data-testid="image-lightbox"
      onKeyDown={(e) => {
        if (many && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
          e.preventDefault();
          step(e.key === "ArrowRight" ? 1 : -1);
          return;
        }
        onKeyDown(e);
      }}
      className={cn(
        "fixed inset-0 z-(--z-modal) [transition:background_var(--dur)_var(--ease)]",
        visible ? "bg-black/85" : "bg-black/0",
      )}>
      {/* The trap's container, so the close and step buttons are inside it and
          Tab cannot wander back to the page underneath. Clicking the space
          around the picture closes, the way every image viewer does. */}
      <div ref={panelRef} tabIndex={-1}
        className="relative flex size-full items-center justify-center p-4 outline-none"
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <figure className="m-0 flex max-h-full flex-col items-center gap-3 p-0">
          <img src={shown.src} alt={shown.alt} data-testid="image-lightbox-image"
            className={cn(
              "max-h-[85vh] max-w-[92vw] rounded-sm object-contain [transition:opacity_var(--dur)_var(--ease)]",
              visible ? "opacity-100" : "opacity-0",
            )} />
          {many && (
            <figcaption className="text-xs text-white/70" data-testid="image-lightbox-count">
              {index + 1} of {images.length}
            </figcaption>
          )}
        </figure>

        <button type="button" aria-label="Close" title="Close (Esc)" onClick={onClose}
          data-testid="image-lightbox-close" className={cn(BTN, "top-4 right-4")}>
          <Icon name="x" size={16} />
        </button>
        {many && (
          <>
            <button type="button" aria-label="Previous image" onClick={() => step(-1)}
              data-testid="image-lightbox-prev"
              className={cn(BTN, "top-1/2 left-4 -translate-y-1/2 rotate-180")}>
              <Icon name="chev" size={16} />
            </button>
            <button type="button" aria-label="Next image" onClick={() => step(1)}
              data-testid="image-lightbox-next"
              className={cn(BTN, "top-1/2 right-4 -translate-y-1/2")}>
              <Icon name="chev" size={16} />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Which image of a group is open full screen, if any. */
export function useLightbox() {
  const [index, setIndex] = useState<number | null>(null);
  return { index, open: setIndex, move: setIndex, close: useCallback(() => setIndex(null), []) };
}

/** The whole thumbnail is the trigger: a thumbnail is small on purpose, and
 *  the only way to actually read one is to open it. */
export const LIGHTBOX_TRIGGER = "block size-full cursor-zoom-in border-0 bg-transparent p-0";
