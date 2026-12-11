"use client";

/**
 * A tour on the live page (components/tour): the spotlight around the step's
 * target, the focal point on a control to press, and the card that says what
 * to do. It stays mounted for the whole tour, so between two steps the
 * spotlight and the card glide from one target to the next.
 *
 * The page underneath keeps working: only clicks on the dim are held (they
 * nudge the card instead), the spotlight lets a click through to the target,
 * and Escape or "Skip tour" ends it. Nothing is drawn until a target is on
 * screen and settled, and a target that never shows is passed over. A menu
 * or dialog the student opens over the page pauses the tour until it closes,
 * and a student who is already ahead of the tour (the menu open before the
 * tour showed) is met at the step they reached.
 */
import "./tour.css";
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MOTION, cssBezier } from "@/lib/designTokens";
import { SAPLING_SYMBOL_SRC, saplingSymbolWidth } from "@/lib/saplingSymbol";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { alreadyDone, bodyFor, controlOf, WAIT_MS, type TourStep } from "./tours";
import { centerCard, onScreen, placeCard, RIPPLE, sameBox, SPOT_PAD, spotFor, type Box, type Placement } from "./place";
import { boxOf, coveringLayer, findTarget, focusableIn, focusablesIn, isDisabled, isShown, isTextEntry, scrollToMiddle, targetReady, watchPage } from "./target";

/** Measurements in a row that must agree before a target counts as settled
 *  (an entrance animation or a late layout shift would move the spotlight). */
const SETTLED = 3;

/** How long the student must have backed out (the step before ready again,
 *  this one's target gone, the window focused: no file picker open) before
 *  the tour goes back a step. Long enough for a dialog to open after a file
 *  is picked. */
export const RETREAT_MS = 2_500;

/** How long a step's control may stay unusable (Upload with no course yet)
 *  before the tour gives up: the page says why, and an invisible tour
 *  waiting minutes for it helps no one. */
export const DISABLED_MS = 3_000;

/** A dialog that holds the page's keyboard until it is answered. */
const MODAL = '[role="dialog"][aria-modal="true"], dialog[open]';

/** The welcome's mark: the Sapling symbol at this height. */
const MARK_H = 36;

/** The corner radius a spotlight or a focal ring takes around an element. */
function radiusOf(el: HTMLElement, pad: number): number {
  return (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) + pad;
}

export interface TourOverlayProps {
  step: TourStep;
  index: number;
  total: number;
  /** The tour's later steps, in order: one already on screen is jumped to. */
  ahead: readonly TourStep[];
  /** On to the next step. `acted`: the student used an `act` step's control. */
  onNext: (acted?: boolean) => void;
  /** The student is already at `ahead[offset]`. */
  onJump: (offset: number) => void;
  /** The step this one goes back to when the student backs out (`TourStep.backTo`). */
  back?: TourStep | null;
  onBack?: () => void;
  onSkip: () => void;
  /** The step's target never showed: the tour passes over it. */
  onMissing: () => void;
  /** A step is on screen. */
  onShown?: () => void;
}

interface Found {
  step: TourStep;
  index: number;
  total: number;
  el: HTMLElement;
  kind: TourStep["kind"];
  body: string;
}

function place(el: HTMLElement, x: number, y: number) {
  el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

function size(el: HTMLElement, w: number, h: number) {
  el.style.width = `${Math.max(0, w)}px`;
  el.style.height = `${Math.max(0, h)}px`;
}

/** The card grows out of its arrow. */
function originOf(p: Placement): string {
  switch (p.side) {
    case "bottom":
      return `${p.arrow}px 0`;
    case "top":
      return `${p.arrow}px 100%`;
    case "right":
      return `0 ${p.arrow}px`;
    case "left":
      return `100% ${p.arrow}px`;
    default:
      return "50% 100%";
  }
}

/** The first later step whose target is already up and clear: the student got there first. */
function readyAhead(ahead: readonly TourStep[]): number {
  return ahead.findIndex(s => {
    const el = findTarget(s.target);
    return !!el && targetReady(s, el);
  });
}

/** What the step's target comes out of (`TourStep.pending`) has left the page. */
function nothingPending(step: TourStep): boolean {
  return !!step.pending && !document.querySelector(step.pending);
}

/** Positions written before this are a first placement: no glide from the corner. */
function settle(el: HTMLElement | null) {
  if (!el || el.dataset.placed !== undefined) return;
  void el.offsetWidth;
  el.dataset.placed = "";
}

export function TourOverlay(props: TourOverlayProps) {
  const { step, index, total } = props;
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const reduce = usePrefersReducedMotion();
  const titleId = useId();
  const bodyId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const beaconRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const blockRefs = useRef<(HTMLDivElement | null)[]>([]);

  // The step on screen. It outlives a step change until the next target is
  // found, so the card keeps its words while the dim fades between them.
  const [found, setFound] = useState<Found | null>(null);
  // A target the page re-rendered away: the step looks for it again.
  const [lost, setLost] = useState<HTMLElement | null>(null);
  const target = found && found.step === step && found.el !== lost ? found.el : null;
  // How the step on screen runs (an `act` step the page has already done explains).
  const kind = target && found ? found.kind : null;

  // Seek: wait for the step's target to show, get ready and stop moving.
  useEffect(() => {
    if (target) return;
    let last: Box | null = null;
    let agree = 0;
    let backedOut = 0;
    let disabled = 0;
    // A step with something pending is not timed: it ends when that leaves the page.
    const wait = step.pending ? Infinity : WAIT_MS[step.wait ?? "page"];
    return watchPage(() => {
      const el = findTarget(step.target);
      // The control is there and nothing covers it, but it can't be used.
      if (el && step.kind === "act" && isDisabled(controlOf(step, el)) && !coveringLayer(el)) {
        disabled ||= performance.now();
        if (performance.now() - disabled < DISABLED_MS) return "wait";
        latest.current.onSkip();
        return "found";
      }
      disabled = 0;
      if (!el || !targetReady(step, el)) {
        last = null;
        agree = 0;
        const k = readyAhead(latest.current.ahead);
        if (k >= 0) {
          latest.current.onJump(k);
          return "found";
        }
        // What the target comes out of has gone without it: nothing to wait for.
        if (!el && nothingPending(step)) {
          latest.current.onMissing();
          return "found";
        }
        // Backed out: the earlier step is ready again and stays so.
        const back = latest.current.back;
        const backEl = back && document.hasFocus() ? findTarget(back.target) : null;
        if (!back || !backEl || !targetReady(back, backEl)) {
          backedOut = 0;
          return "wait";
        }
        backedOut ||= performance.now();
        if (performance.now() - backedOut < RETREAT_MS) return "wait";
        latest.current.onBack?.();
        return "found";
      }
      const box = boxOf(el);
      agree = last && sameBox(last, box) ? agree + 1 : 0;
      last = box;
      if (agree < SETTLED) return "frame";
      // Done for the student already (a course picked for them): on to the next step.
      if (alreadyDone(step, el)) {
        latest.current.onNext();
        return "found";
      }
      setFound({ step, index, total, el, kind: step.kind, body: bodyFor(step, el) });
      return "found";
    }, wait, () => latest.current.onMissing());
  }, [step, index, total, target]);

  // Follow: keep the spotlight, the focal point, the blockers and the card on
  // the target while the page scrolls, resizes or reflows.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const spot = spotRef.current;
    const card = cardRef.current;
    const inner = innerRef.current;
    if (!target || !root || !spot || !card || !inner) return;
    const radius = radiusOf(target, SPOT_PAD);
    // The focal point rings the control to press, which may sit inside a bigger target.
    const control = controlOf(step, target);
    const ringRadius = (control === target ? radius : radiusOf(control, SPOT_PAD)) + RIPPLE;
    let frame = 0;
    // What was last drawn: a page that animates (the dashboard's map) calls
    // this every frame, and nothing is written unless something moved.
    let drawn = "";
    const layout = () => {
      frame = 0;
      // Something the student opened is over the page: step aside until it
      // closes, or meet them at a later step it holds.
      const cover = coveringLayer(target);
      root.toggleAttribute("data-paused", !!cover);
      card.inert = !!cover;
      if (cover) {
        drawn = "";
        const k = readyAhead(latest.current.ahead);
        if (k >= 0) latest.current.onJump(k);
        return;
      }
      if (!target.isConnected || !isShown(target)) {
        setLost(target);
        return;
      }
      const view = { w: document.documentElement.clientWidth, h: window.innerHeight };
      // A welcome has no hole: a spotlight of no size in the middle, so the
      // next step's spotlight opens out of the centre.
      const s = step.center ? { x: view.w / 2, y: view.h / 2, w: 0, h: 0 } : spotFor(boxOf(target), view);
      const beacon = beaconRef.current;
      const b = beacon && control !== target ? spotFor(boxOf(control), view) : s;
      const cardSize = { w: card.offsetWidth, h: card.offsetHeight };
      // Clicks get through to the spotlight, or to the whole dialog a step
      // points into: its Cancel and other controls stay in reach.
      const modal = step.center ? null : target.closest<HTMLElement>(MODAL);
      const h = modal ? spotFor(boxOf(modal), view) : s;
      const key = [s.x, s.y, s.w, s.h, b.x, b.y, b.w, b.h, h.x, h.y, h.w, h.h, view.w, view.h, cardSize.w, cardSize.h, !!beacon].join();
      if (key === drawn) return;
      drawn = key;
      place(spot, s.x, s.y);
      size(spot, s.w, s.h);
      spot.style.borderRadius = `${radius}px`;
      if (beacon) {
        // The rings start on the control's frame and grow RIPPLE past it on every side.
        place(beacon, b.x - RIPPLE, b.y - RIPPLE);
        size(beacon, b.w + 2 * RIPPLE, b.h + 2 * RIPPLE);
        beacon.style.borderRadius = `${ringRadius}px`;
        beacon.style.setProperty("--tour-from", `${b.w / (b.w + 2 * RIPPLE)} ${b.h / (b.h + 2 * RIPPLE)}`);
        beacon.toggleAttribute("data-inside", control !== target);
      }
      const [top, bottom, left, right] = blockRefs.current;
      if (top) { place(top, 0, 0); size(top, view.w, h.y); }
      if (bottom) { place(bottom, 0, h.y + h.h); size(bottom, view.w, view.h - h.y - h.h); }
      if (left) { place(left, 0, h.y); size(left, h.x, h.h); }
      if (right) { place(right, h.x + h.w, h.y); size(right, view.w - h.x - h.w, h.h); }
      // Inside a dialog the card keeps off the dialog's other controls.
      const controls = modal
        ? focusablesIn(modal).filter(c => !target.contains(c) && !c.contains(target)).map(boxOf)
        : [];
      const p = step.center
        ? centerCard(cardSize, view)
        : placeCard(s, cardSize, view, step.side, step.sideOnly, {
          clear: control !== target ? b : undefined,
          controls,
          within: modal ? h : undefined,
        });
      place(card, p.x, p.y);
      card.dataset.side = p.side ?? "none";
      card.style.setProperty("--tour-arrow", `${p.arrow}px`);
      inner.style.setProperty("--tour-origin", originOf(p));
      settle(spot);
      settle(beaconRef.current);
      settle(card);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(layout);
    };
    layout();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(target);
    resize?.observe(card);
    // Our own writes are mutations too: only the page's count.
    const mutations = new MutationObserver(records => {
      if (records.some(r => !root.contains(r.target))) schedule();
    });
    mutations.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", schedule);
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", schedule);
    // What no observer reports: a target or a menu moved by an animation.
    const tick = window.setInterval(schedule, 250);
    return () => {
      window.clearInterval(tick);
      root.removeAttribute("data-paused");
      card.inert = false;
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("scroll", schedule, { capture: true });
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [target, step]);

  // A step arriving: bring its target on screen, say so.
  useEffect(() => {
    if (!target) return;
    const view = { w: document.documentElement.clientWidth, h: window.innerHeight };
    if (!step.center && !onScreen(boxOf(target), view)) {
      scrollToMiddle(target, !reduce);
    }
    latest.current.onShown?.();
    // Once per step: `reduce` changing mid-step must not scroll again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  // The keyboard goes where the step points: the card on a step that
  // explains (a screen reader reads it out, Enter moves on, Tab reaches its
  // buttons); the control itself on a step to act on, described by the card,
  // so a screen reader hears what to do and Enter does it. A text field on a
  // touch screen is left alone (focusing it would open the keyboard).
  useEffect(() => {
    if (!target) return;
    if (kind === "explain") {
      cardRef.current?.focus({ preventScroll: true });
      return;
    }
    const control = focusableIn(controlOf(step, target));
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (!control || (coarse && isTextEntry(control))) {
      cardRef.current?.focus({ preventScroll: true });
      return;
    }
    const before = control.getAttribute("aria-describedby");
    control.setAttribute("aria-describedby", before ? `${before} ${bodyId}` : bodyId);
    // The spotlight's ring is its focus ring while the tour points at it: one ring, not two.
    control.setAttribute("data-tour-focus", "");
    control.focus({ preventScroll: true });
    return () => {
      control.removeAttribute("data-tour-focus");
      if (before === null) control.removeAttribute("aria-describedby");
      else control.setAttribute("aria-describedby", before);
    };
  }, [target, kind, bodyId, step]);

  // An `act` step moves on when the student uses its control: a press, or
  // typing into it. After the page's own handler, so the control does its job.
  useEffect(() => {
    if (!target || kind !== "act") return;
    let used = false;
    let timer = 0;
    const control = controlOf(step, target);
    const use = (e: Event) => {
      if (used || !(e.target instanceof Node) || !control.contains(e.target)) return;
      used = true;
      timer = window.setTimeout(() => latest.current.onNext(true), 0);
    };
    document.addEventListener("click", use, true);
    document.addEventListener("input", use, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", use, true);
      document.removeEventListener("input", use, true);
    };
  }, [target, kind, step]);

  // The keyboard stays where the tour is: Tab cycles the card's buttons and
  // the controls in the spotlight, never the dimmed page it can't see. Not
  // inside a dialog (it keeps the keyboard itself), nor while the tour has
  // stepped aside for a menu the student opened.
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      const card = cardRef.current;
      const root = rootRef.current;
      if (e.key !== "Tab" || e.defaultPrevented || !card || root?.hasAttribute("data-paused")) return;
      if (target.closest('[role="dialog"][aria-modal="true"], dialog')) return;
      const stops = [...focusablesIn(card), ...(step.center ? [] : focusablesIn(target))];
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const to = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      e.preventDefault();
      stops[to].focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, step]);

  // Escape ends the tour, unless something on the page used the key first:
  // on `window`, past the page's own handlers (a dialog stops the key there).
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) latest.current.onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  // Focus left in the card when the tour ends goes back to the page: into
  // the dialog the last step pointed into, when it is still open (its own
  // keyboard handling works only from inside it), else to the page's main
  // content. A layout effect: its cleanup runs before the card leaves.
  // The card may not be drawn yet when the overlay mounts (it waits for its
  // target), so the card is read at the end, kept in its own ref.
  const lastTarget = useRef<HTMLElement | null>(null);
  const lastCard = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (target) lastTarget.current = target;
    if (cardRef.current) lastCard.current = cardRef.current;
  });
  useLayoutEffect(() => {
    const ends = { target: lastTarget, card: lastCard };
    return () => {
      if (!ends.card.current?.contains(document.activeElement)) return;
      const t = ends.target.current;
      const dialog = t?.isConnected ? t.closest<HTMLElement>(MODAL) : null;
      const into = dialog && t ? focusableIn(t) ?? focusableIn(dialog) : null;
      (into ?? document.getElementById("main-content"))?.focus({ preventScroll: true });
    };
  }, []);

  const nudge = () => {
    if (reduce) return;
    innerRef.current?.animate?.(
      [{ scale: "1" }, { scale: "1.03" }, { scale: "1" }],
      { duration: MOTION.duration.base * 1000, easing: cssBezier(MOTION.ease.out) },
    );
  };

  if (!found) return null;
  const shown = found.step;
  const center = !!shown.center;
  const last = found.index === found.total - 1;
  // A lone step that explains needs one way out, not two.
  const shownKind = found.kind;
  const skippable = !(found.total === 1 && shownKind === "explain");
  const skipLabel = center || found.total === 1 ? "Not now" : "Skip tour";
  const nextLabel = center ? "Show me around" : last ? "Got it" : "Next";

  const skip = skippable && (
    <button type="button" className="tour-skip" onClick={() => latest.current.onSkip()} data-testid="tour-skip">
      {skipLabel}
    </button>
  );
  const next = shownKind === "explain" && (
    <button
      ref={nextRef}
      type="button"
      className="tour-next"
      onClick={() => target && latest.current.onNext()}
      data-testid="tour-next"
    >
      {nextLabel}
    </button>
  );

  return createPortal(
    <div
      ref={rootRef}
      className="tour"
      data-tour=""
      data-phase={target ? "shown" : "seeking"}
      data-center={center ? "" : undefined}
      // Between steps the last card is still drawn, fading: not to be pressed again.
      inert={!target}
      data-testid="tour"
      data-tour-step={shown.id}
    >
      {[0, 1, 2, 3].map(i => (
        <div
          key={i}
          ref={el => {
            blockRefs.current[i] = el;
          }}
          className="tour-block"
          aria-hidden
          onPointerDown={nudge}
        />
      ))}
      <div ref={spotRef} className="tour-spot" aria-hidden data-testid="tour-spotlight" />
      {shownKind === "act" && (
        <span ref={beaconRef} className="tour-beacon" aria-hidden data-testid="tour-beacon">
          <span />
          <span />
        </span>
      )}
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        // Enter on the card itself moves on, as Next would (its buttons keep their own Enter).
        onKeyDown={e => {
          if (e.key === "Enter" && e.target === e.currentTarget && shownKind === "explain" && target) {
            e.preventDefault();
            latest.current.onNext();
          }
        }}
        data-testid="tour-card"
      >
        <div ref={innerRef} className="tour-card-inner">
          <span className="tour-arrow" aria-hidden />
          <div key={shown.id} className="tour-content">
            {center && (
              <img
                className="tour-mark"
                src={SAPLING_SYMBOL_SRC}
                alt=""
                aria-hidden
                width={saplingSymbolWidth(MARK_H)}
                height={MARK_H}
                draggable={false}
              />
            )}
            {found.total > 1 && !center && (
              <div className="tour-progress" data-testid="tour-progress">
                {Array.from({ length: found.total }, (_, i) => (
                  <span key={i} aria-hidden data-on={i <= found.index ? "" : undefined} />
                ))}
                <span className="sr-only">Step {found.index + 1} of {found.total}</span>
              </div>
            )}
            <h2 id={titleId} className="tour-title">{shown.title}</h2>
            <p id={bodyId} className="tour-body">{found.body}</p>
            {(skip || next) && (
              <div className="tour-foot">
                {center ? <>{next}{skip}</> : <>{skip}{next}</>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
