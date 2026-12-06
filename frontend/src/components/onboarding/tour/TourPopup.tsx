"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MousePointerClick } from "lucide-react";
import { createPortal } from "react-dom";
import { useOverlayBehaviour } from "@/components/Dialog";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { createPracticeLock } from "./practiceLock";
import { TourExample } from "./TourExample";
import type { TourStep } from "./tourPages";
import styles from "./TourPopup.module.css";

const GAP = 12;
const PADDING = 4;
const MAX_WIDTH = 380;

type Bounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type Spotlight = Bounds & {
  popupLeft: number;
  popupTop: number;
  cue: Bounds | null;
  retained: Bounds | null;
  tracking: boolean;
};

function findTarget(root: HTMLElement, selectors: string): HTMLElement | undefined {
  for (const selector of selectors.split(",")) {
    const target = [...root.querySelectorAll<HTMLElement>(selector)].find(element => element.getClientRects().length);
    if (target) return target;
  }
  return undefined;
}

function viewportBounds(anchor: HTMLElement, padding: number): Bounds | null {
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(0, rect.left - padding);
  const top = Math.max(0, rect.top - padding);
  const right = Math.min(document.documentElement.clientWidth, rect.right + padding);
  const bottom = Math.min(window.innerHeight, rect.bottom + padding);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

function measureSpotlight(anchor: HTMLElement, panelHeight: number, beside: boolean, cue: HTMLElement | undefined, retained: HTMLElement | undefined): Spotlight | null {
  const bounds = viewportBounds(anchor, PADDING);
  if (!bounds) return null;
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  const { left, top, height } = bounds;
  const bottom = top + height;
  const geometry = {
    ...bounds,
    cue: cue ? viewportBounds(cue, 2) : null,
    retained: retained ? viewportBounds(retained, PADDING) : null,
    tracking: beside,
  };
  const popupWidth = Math.min(MAX_WIDTH, viewportWidth - 2 * GAP);
  if (beside && left - popupWidth >= 2 * GAP) {
    const sampleBottom = geometry.retained ? geometry.retained.top + geometry.retained.height + GAP : top;
    return { ...geometry, popupLeft: left - popupWidth - GAP,
      popupTop: Math.max(GAP, Math.min(Math.max(top, sampleBottom), viewportHeight - panelHeight - GAP)) };
  }
  const popupLeft = Math.max(GAP, Math.min(left, viewportWidth - popupWidth - GAP));
  const fitsBelow = bottom + GAP + panelHeight <= viewportHeight - GAP;
  const fitsAbove = top - GAP - panelHeight >= GAP;
  const right = left + bounds.width;
  if (!fitsAbove && !fitsBelow && right + popupWidth + 2 * GAP <= viewportWidth) {
    return { ...geometry, popupLeft: right + GAP, popupTop: Math.max(GAP, Math.min(top, viewportHeight - panelHeight - GAP)) };
  }
  const popupTop = fitsBelow ? bottom + GAP : fitsAbove ? top - GAP - panelHeight : Math.max(GAP, viewportHeight - panelHeight - GAP);
  return { ...geometry, popupLeft, popupTop };
}

function SpotlightShape({ rect, fill, outline = false }: { rect: Spotlight; fill: string; outline?: boolean }) {
  return (
    <rect
      data-testid={outline ? "product-tour-spotlight" : undefined}
      width={rect.width} height={rect.height} rx={4} fill={fill}
      stroke={outline ? "var(--accent)" : undefined} strokeWidth={2}
      className={rect.tracking ? undefined : "motion-safe:transition-[transform,width,height] motion-safe:duration-300 motion-safe:ease-out"}
      style={{ transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`, width: rect.width, height: rect.height }}
    />
  );
}

type SpotlightState = { stepId: string; path: string; rect: Spotlight | null; animateCoach: boolean };

function targetIsEntering(anchor: HTMLElement, root: HTMLElement) {
  for (let node: HTMLElement | null = anchor; node && root.contains(node); node = node.parentElement) {
    if (node.getAnimations?.().some(animation =>
      animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime),
    )) return true;
  }
  return false;
}

function settleDestination() {
  let stableSince = 0;
  let previous = "";
  return (rect: Spotlight) => {
    const now = performance.now();
    const position = [rect.left, rect.top, rect.width, rect.height, rect.popupLeft, rect.popupTop].map(Math.round).join(",");
    if (position !== previous) {
      previous = position;
      stableSince = now;
    }
    return now - stableSince >= 64;
  };
}

type HandoffPosition = { stepId: string; transform: string };

function popupPosition(spotlight: SpotlightState | null, step: TourStep, pageReady: boolean, handoffPosition: HandoffPosition | null) {
  const rect = spotlight?.rect;
  const navigationRect = pageReady && spotlight?.stepId === step.id ? rect : null;
  const popupTransform = rect
    ? `translate3d(${rect.popupLeft}px, ${rect.popupTop}px, 0)`
    : "translate3d(calc(50vw - 50%), calc(50dvh - 50%), 0)";
  const pinned = handoffPosition && spotlight?.stepId === handoffPosition.stepId ? handoffPosition : null;
  const coachMotion = !pinned && spotlight?.animateCoach ? "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out" : "";
  const coachStyle = { transform: pinned?.transform ?? popupTransform, opacity: spotlight ? 1 : 0 };
  return { rect: pageReady && spotlight?.path === step.path ? rect : null, navigationRect, coachMotion, coachStyle };
}

function TourProgress({ index, total }: { index: number; total: number }) {
  const percent = Math.round(100 * index / Math.max(1, total - 1));
  return (
    <div role="progressbar" aria-label="Tour progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      className="mt-4 h-1.5 overflow-hidden rounded-full bg-sap-100">
      <div className="h-full origin-left rounded-full bg-brand-forest motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"
        style={{ transform: `scaleX(${percent / 100})` }} />
    </div>
  );
}

export function TourPopup({ step, index, total, pageReady, last, interactive, onBack, onNext, onSkip }: {
  step: TourStep;
  index: number;
  total: number;
  pageReady: boolean;
  last: boolean;
  interactive: boolean;
  onBack?: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const destination = step.kind === "handoff" ? step.destination : null;
  const handoff = destination !== null;
  const { id, target, path } = step;
  const [fallbackStep, setFallbackStep] = useState<string>();
  const copy = (fallbackStep === id && step.fallback) || step;
  const maskId = useId();
  const titleId = useId();
  const descriptionId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const placedPath = useRef<string>(null);
  const [handoffPosition, setHandoffPosition] = useState<HandoffPosition | null>(null);
  const [spotlight, setSpotlight] = useState<SpotlightState | null>(null);
  const { mounted, panelRef, onKeyDown } = useOverlayBehaviour({ open: !interactive, dismissible: false, onClose: onSkip, initialFocusRef: heading });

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
    const resize = new ResizeObserver(schedule);
    const targets = () => {
      const primary = findTarget(main, target);
      const selector = step.practice?.control;
      const control = primary && selector && !primary.matches(selector) ? findTarget(primary, selector) : primary;
      const detailsSelector = step.practice?.details;
      const details = detailsSelector ? findTarget(document.body, detailsSelector) : undefined;
      return { primary, control, details };
    };
    const lock = interactive ? createPracticeLock(() => {
      const { control, details } = targets();
      return [panel, control, details].filter((node): node is HTMLElement => Boolean(node));
    }, () => heading.current?.focus({ preventScroll: true })) : undefined;
    const mutation = new MutationObserver(() => {
      lock?.update();
      schedule();
    });

    const destinationSettled = settleDestination();
    const canPlace = (rect: Spotlight | null, node: HTMLElement): rect is Spotlight => {
      if (!rect) return false;
      const entering = placedPath.current !== path;
      if (entering && (targetIsEntering(node, main) || !destinationSettled(rect))) {
        schedule();
        return false;
      }
      placedPath.current = path;
      return true;
    };
    const measure = () => {
      frame = undefined;
      if (main.querySelector("[data-tour-page-pending]")) return;
      const { primary, control, details } = targets();
      const alternate = !primary && step.fallback ? findTarget(main, step.fallback.target) : undefined;
      setFallbackStep(alternate ? id : undefined);
      const nextAnchor = details && !primary?.contains(details) ? details : primary || alternate;
      const cue = !details && control !== primary ? control : undefined;
      if (nextAnchor !== anchor) {
        lock?.update();
        if (anchor) resize.unobserve(anchor);
        anchor = nextAnchor;
        if (anchor) {
          resize.observe(anchor);
          if (!handoff && anchor !== details) anchor.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
        }
      }
      if (anchor?.getAnimations?.().some(animation => animation.playState === "running")) schedule();
      const rect = anchor ? measureSpotlight(anchor, panel.offsetHeight, Boolean(details), cue, anchor === details ? primary : undefined) : null;
      // Leave the coach at the handoff until the destination has settled.
      if (!anchor || anchor.hasAttribute("data-tour-target-pending") || !canPlace(rect, anchor)) return;
      setSpotlight(previous => {
        if (previous?.stepId === id && JSON.stringify(previous.rect) === JSON.stringify(rect)) return previous;
        return { stepId: id, path, rect, animateCoach: Boolean(previous?.rect) };
      });
    };

    function schedule() {
      if (frame === undefined) frame = requestAnimationFrame(measure);
    }

    resize.observe(main);
    resize.observe(panel);
    lock?.update();
    mutation.observe(interactive ? document.body : main, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-tour-page-pending", "data-tour-target-pending"],
    });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      lock?.dispose();
      resize.disconnect();
      mutation.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [mounted, pageReady, id, path, target, handoff, interactive, step.fallback, step.practice]);

  if (!mounted) return null;
  const { rect, navigationRect, coachMotion, coachStyle } = popupPosition(spotlight, step, pageReady, handoffPosition);
  const actionTarget = rect?.cue ?? (destination ? navigationRect : null);
  return createPortal(
    <div className={`fixed inset-0 z-[2000] isolate grid place-items-center p-3 ${styles.overlay} ${interactive ? "pointer-events-none" : ""}`} data-testid="product-tour-overlay" data-tour-step={id}
      ref={panelRef} role="dialog" aria-modal={!interactive} aria-labelledby={titleId} aria-describedby={descriptionId}
      onKeyDown={event => {
        if (interactive) return;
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
            {rect && <SpotlightShape rect={rect} fill="black" />}
            {rect?.retained && (
              <rect data-testid="product-tour-retained-cutout" x={rect.retained.left} y={rect.retained.top}
                width={rect.retained.width} height={rect.retained.height} rx={4} fill="black" />
            )}
          </mask>
        </defs>
        <rect data-testid="product-tour-backdrop" width="100%" height="100%" fill="var(--ink-900)" fillOpacity={0.55} mask={`url(#${maskId})`} />
        {rect && <SpotlightShape rect={rect} fill="none" outline />}
        {rect?.cue && (
          <rect data-testid="product-tour-action-cue" x={rect.cue.left} y={rect.cue.top}
            width={rect.cue.width} height={rect.cue.height} rx={4}
            fill="none" stroke="var(--accent)" strokeWidth={2.5} />
        )}
      </svg>
      {actionTarget && (
        <span aria-hidden="true" data-testid="product-tour-click-badge"
          className="pointer-events-none absolute z-20 grid size-6 place-items-center rounded-full border border-bg-panel bg-brand-forest text-accent-fg shadow-sm"
          style={{ left: `min(calc(100% - 1.5rem), ${actionTarget.left + actionTarget.width - 10}px)`, top: Math.max(0, actionTarget.top - 10) }}>
          <MousePointerClick size={13} />
        </span>
      )}
      {destination && navigationRect && (
        <a href={destination.href} aria-label={destination.label} onClick={event => {
          event.preventDefault();
          const panel = popupRef.current;
          if (panel) setHandoffPosition({ stepId: id, transform: getComputedStyle(panel).transform });
          onNext();
        }}
          data-testid="product-tour-navigation-target"
          className="absolute z-10 rounded-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
          style={{ left: navigationRect.left, top: navigationRect.top, width: navigationRect.width, height: navigationRect.height }} />
      )}
      <div ref={popupRef}
        data-testid="product-tour-popup"
        className={`pointer-events-auto absolute left-0 top-0 w-[calc(100%-24px)] max-w-95 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-lg border border-border bg-bg-panel p-5 text-text shadow-lg ${coachMotion}`}
        style={coachStyle}>
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-dim">
          {destination && <span aria-hidden="true" className="inline-flex text-brand-forest"><Icon name={destination.icon} size={16} /></span>}
          <span>{destination ? `Next up · ${destination.label}` : `${step.page} tour`}</span>
        </div>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="font-serif text-2xl font-semibold outline-none">{copy.title}</h2>
        <p id={descriptionId} className="mt-2 text-base leading-relaxed text-text-dim">{copy.description}</p>
        {step.example && <TourExample key={id} example={step.example} />}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button variant="link" className="mr-auto" data-testid="product-tour-skip" onClick={onSkip}>Skip tour</Button>
          {onBack && <Button data-testid="product-tour-back" onClick={onBack}>Back</Button>}
          {!handoff && <Button variant="primary" data-testid={last ? "product-tour-finish" : "product-tour-next"} disabled={!pageReady} onClick={onNext}>
            {last ? "Finish" : "Next"}
          </Button>}
        </div>
        <TourProgress index={index} total={total} />
      </div>
    </div>,
    document.body,
  );
}
