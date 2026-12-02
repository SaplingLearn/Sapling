"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOverlayBehaviour } from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { TourExample } from "./TourExample";
import type { TourStep } from "./tourPages";

const GAP = 12;
const PADDING = 6;
const MAX_WIDTH = 380;
const TARGET_GRACE_MS = 300;

type Spotlight = {
  left: number;
  top: number;
  width: number;
  height: number;
  popupLeft: number;
  popupTop: number;
};

function findTarget(root: HTMLElement, selectors: string): HTMLElement | undefined {
  for (const selector of selectors.split(",")) {
    const target = [...root.querySelectorAll<HTMLElement>(selector)].find(element => element.getClientRects().length);
    if (target) return target;
  }
  return undefined;
}

function measureSpotlight(anchor: HTMLElement, panelHeight: number): Spotlight | null {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(0, rect.left - PADDING);
  const top = Math.max(0, rect.top - PADDING);
  const right = Math.min(viewportWidth, rect.right + PADDING);
  const bottom = Math.min(viewportHeight, rect.bottom + PADDING);
  if (right <= left || bottom <= top) return null;

  const popupWidth = Math.min(MAX_WIDTH, viewportWidth - 2 * GAP);
  const popupLeft = Math.max(GAP, Math.min(left, viewportWidth - popupWidth - GAP));
  const fitsBelow = bottom + GAP + panelHeight <= viewportHeight - GAP;
  const fitsAbove = top - GAP - panelHeight >= GAP;
  const popupTop = fitsBelow ? bottom + GAP : fitsAbove ? top - GAP - panelHeight : Math.max(GAP, viewportHeight - panelHeight - GAP);
  return { left, top, width: right - left, height: bottom - top, popupLeft, popupTop };
}

export function TourPopup({ step, index, total, pageReady, last, courseSummary, onBack, onNext, onSkip }: {
  step: TourStep;
  index: number;
  total: number;
  pageReady: boolean;
  last: boolean;
  courseSummary?: string;
  onBack?: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const destination = step.kind === "handoff" ? step.destination : null;
  const handoff = destination !== null;
  const { id, target } = step;
  const maskId = useId();
  const titleId = useId();
  const descriptionId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [spotlight, setSpotlight] = useState<{ stepId: string; rect: Spotlight | null } | null>(null);
  const { mounted, panelRef, onKeyDown } = useOverlayBehaviour({ open: true, dismissible: false, onClose: onSkip, initialFocusRef: heading });

  useEffect(() => {
    if (mounted) heading.current?.focus({ preventScroll: true });
  }, [mounted, id]);

  useEffect(() => {
    if (!mounted || !pageReady) return;
    const main = handoff ? document.querySelector<HTMLElement>("[data-product-tour-app]") : document.getElementById("main-content");
    const panel = popupRef.current;
    if (!main || !panel) return;
    let frame: number | undefined;
    let anchor: HTMLElement | undefined;
    let waitingForTarget = true;
    const resize = new ResizeObserver(schedule);
    const mutation = new MutationObserver(schedule);

    const measure = () => {
      frame = undefined;
      const nextAnchor = findTarget(main, target);
      if (nextAnchor !== anchor) {
        if (anchor) resize.unobserve(anchor);
        anchor = nextAnchor;
        if (anchor) {
          resize.observe(anchor);
          if (!handoff) anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }
      const rect = anchor ? measureSpotlight(anchor, panel.offsetHeight) : null;
      // Keep the previous position while a destination mounts so the popup
      // can travel straight to its next target without jumping via the center.
      if (rect) waitingForTarget = false;
      if (waitingForTarget) return;
      setSpotlight(previous => previous?.stepId === id && JSON.stringify(previous.rect) === JSON.stringify(rect)
        ? previous : { stepId: id, rect });
    };

    function schedule() {
      if (frame === undefined) frame = requestAnimationFrame(measure);
    }

    resize.observe(main);
    resize.observe(panel);
    mutation.observe(main, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    const fallback = window.setTimeout(() => {
      waitingForTarget = false;
      schedule();
    }, TARGET_GRACE_MS);
    return () => {
      window.clearTimeout(fallback);
      if (frame !== undefined) cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [mounted, pageReady, id, target, handoff]);

  if (!mounted) return null;
  const rect = spotlight?.rect;
  const navigationRect = pageReady && spotlight?.stepId === id ? rect : null;
  const popupTransform = rect
    ? `translate3d(${rect.popupLeft}px, ${rect.popupTop}px, 0)`
    : "translate3d(calc(50vw - 50%), calc(50dvh - 50%), 0)";
  return createPortal(
    // eslint-disable-next-line no-restricted-syntax -- useOverlayBehaviour supplies focus, Escape and scroll locking.
    <div className="fixed inset-0 z-[2000] isolate grid place-items-center p-3" data-testid="product-tour-overlay"
      ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Tab" && event.shiftKey && event.target === heading.current && !handoff) {
          const controls = popupRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
          if (controls?.length) {
            event.preventDefault();
            controls[controls.length - 1].focus();
            return;
          }
        }
        onKeyDown(event);
      }}>
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect width="100%" height="100%" fill="white" />
            {rect && (
              <rect width={rect.width} height={rect.height} rx={4} fill="black"
                className="motion-safe:transition-[transform,width,height] motion-safe:duration-300 motion-safe:ease-out motion-reduce:transition-none"
                style={{ transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`, width: rect.width, height: rect.height }} />
            )}
          </mask>
        </defs>
        <rect data-testid="product-tour-backdrop" width="100%" height="100%" fill="var(--ink-900)" fillOpacity={0.55} mask={`url(#${maskId})`} />
      </svg>
      {rect && (
        <div aria-hidden="true" data-testid="product-tour-spotlight"
          className="pointer-events-none absolute left-0 top-0 rounded-sm ring-2 ring-accent motion-safe:transition-[transform,width,height] motion-safe:duration-300 motion-safe:ease-out motion-reduce:transition-none"
          style={{ transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`, width: rect.width, height: rect.height }} />
      )}
      {destination && navigationRect && (
        <a href={destination.href} aria-label={destination.label} onClick={event => { event.preventDefault(); onNext(); }}
          data-testid="product-tour-navigation-target"
          className="absolute z-10 rounded-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
          style={{ left: navigationRect.left, top: navigationRect.top, width: navigationRect.width, height: navigationRect.height }} />
      )}
      <div ref={popupRef}
        data-testid="product-tour-popup"
        className="absolute left-0 top-0 w-[calc(100%-24px)] max-w-95 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-lg border border-border bg-bg-panel p-5 text-text shadow-lg motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out motion-reduce:transition-none"
        style={{ transform: popupTransform }}>
        <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-text-dim">
          <span>{handoff ? "Next up" : `${step.page} tour`}</span>
          {!handoff && <span>Step {index + 1} of {total}</span>}
        </div>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="font-serif text-2xl font-semibold outline-none">{step.title}</h2>
        <p id={descriptionId} className="mt-2 text-base leading-relaxed text-text-dim">{step.description}</p>
        {courseSummary && <p className="mt-2 text-sm text-text-dim">{courseSummary}</p>}
        {step.example && <TourExample key={id} example={step.example} />}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button variant="link" className="mr-auto" data-testid="product-tour-skip" onClick={onSkip}>Skip tour</Button>
          {onBack && <Button data-testid="product-tour-back" onClick={onBack}>Back</Button>}
          {!handoff && <Button variant="primary" data-testid={last ? "product-tour-finish" : "product-tour-next"} disabled={!pageReady} onClick={onNext}>
            {last ? "Finish" : "Next"}
          </Button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
