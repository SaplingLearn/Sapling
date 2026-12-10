/**
 * Finding a tour step's target on the live page, and knowing when it is
 * ready to point at: on screen, settled, usable, and not behind a dialog the
 * student has to answer first.
 */
import { controlOf, type TourStep } from "./tours";
import type { Box } from "./place";

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/** Drawn and visible: a size, not `visibility: hidden` or faded out, not inside `inert`. */
export function isShown(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const { w, h } = boxOf(el);
  if (w < 1 || h < 1) return false;
  if (el.closest("[inert]")) return false;
  if (typeof el.checkVisibility === "function") {
    // Both spellings: the options were renamed, and browsers take either.
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true } as CheckVisibilityOptions);
  }
  return getComputedStyle(el).visibility !== "hidden";
}

/** The first visible element the selector list matches, in page order. */
export function findTarget(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll(selector)) {
    if (isShown(el)) return el;
  }
  return null;
}

/** What the page puts over itself: a dialog to answer, or a menu or list the student opened. */
const LAYERS = '[role="dialog"][aria-modal="true"], [role="alertdialog"], dialog[open], [role="menu"], [role="listbox"]';

/**
 * An open dialog, menu or list the target is not in: something the student
 * has to answer or is using. The tour steps aside (waits, or pauses) until it
 * closes, since it would otherwise sit dimmed under the tour's blockers.
 */
export function coveringLayer(target: Element): Element | null {
  for (const d of document.querySelectorAll(LAYERS)) {
    if (d.closest("[data-tour]") || d.contains(target)) continue;
    if (isOpen(d)) return d;
  }
  return null;
}

/** Open, even while it fades in: a size, not hidden, not inside `inert`. Opacity doesn't count. */
function isOpen(el: Element): boolean {
  const { w, h } = boxOf(el);
  if (w < 1 || h < 1 || el.closest("[inert]")) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

/** Ready to point at: the page done loading around it, and an `act` step's control usable. */
export function targetReady(step: TourStep, el: HTMLElement): boolean {
  if (step.waitWhile && document.querySelector(step.waitWhile)) return false;
  if (el.closest('[aria-busy="true"]')) return false;
  if (step.kind === "act" && isDisabled(controlOf(step, el))) return false;
  return !coveringLayer(el);
}

/** A control the student can't use yet. */
export function isDisabled(el: HTMLElement): boolean {
  return el.matches(":disabled") || el.getAttribute("aria-disabled") === "true";
}

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** The control to put the keyboard on: the target itself, or the first control inside it. */
export function focusableIn(el: HTMLElement): HTMLElement | null {
  if (el.matches(FOCUSABLE)) return el;
  return el.querySelector<HTMLElement>(FOCUSABLE);
}

/**
 * Every control the keyboard can reach in `el` (and `el` itself), in page
 * order. Fading in still counts (the tour's card fades in as it takes the
 * keyboard): only no size, `visibility: hidden` or `inert` rule a control out.
 */
export function focusablesIn(el: HTMLElement): HTMLElement[] {
  const all = [...(el.matches(FOCUSABLE) ? [el] : []), ...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return all.filter(c => {
    if (c.tabIndex < 0 || c.matches(":disabled") || c.closest("[inert]")) return false;
    const { w, h } = boxOf(c);
    return w >= 1 && h >= 1 && getComputedStyle(c).visibility !== "hidden";
  });
}

/** Typing into it would open a phone's keyboard. */
export function isTextEntry(el: HTMLElement): boolean {
  return el.matches('textarea, [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"])');
}

/** Kept clear above a target brought to the top of the screen. */
const TOP_GAP = 12;

/**
 * How far down to scroll for a target in a screen of `height` starting at
 * `top`: its middle to the screen's middle. A target taller than the screen
 * (a long list) is shown from its start instead, since its middle would show
 * neither end: left where it is when it already starts in the screen's upper
 * half, else brought to the top.
 */
export function scrollFor(box: { top: number; height: number }, top: number, height: number): number {
  if (box.height <= height) return box.top + box.height / 2 - (top + height / 2);
  const from = box.top - top;
  return from >= 0 && from <= height / 2 ? 0 : from - TOP_GAP;
}

/**
 * Bring a target to the middle of the screen (scrollFor), up or down only:
 * never sideways, which on a page wider than a phone would slide the whole
 * page out of place (and an `overflow-x: hidden` page could not slide it back).
 */
export function scrollToMiddle(el: HTMLElement, smooth: boolean) {
  const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
  const box = el.getBoundingClientRect();
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (!/(auto|scroll)/.test(overflowY) || p.scrollHeight <= p.clientHeight) continue;
    const port = p.getBoundingClientRect();
    p.scrollBy({ top: scrollFor(box, port.top, port.height), behavior });
    return;
  }
  window.scrollBy({ top: scrollFor(box, 0, window.innerHeight), behavior });
}

/** `check`'s answer: found (stop), not yet, or measure again next frame (settling). */
export type WatchResult = "found" | "wait" | "frame";

/**
 * Call `check` whenever the page may have changed (any DOM change, plus a
 * steady tick for changes no mutation reports, like a layout shift), at most
 * once a frame, until it answers "found". After `timeoutMs` without that,
 * `onTimeout` runs instead. Returns the cancel.
 */
export function watchPage(check: () => WatchResult, timeoutMs: number, onTimeout: () => void): () => void {
  const deadline = performance.now() + timeoutMs;
  let frame = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    observer.disconnect();
    window.clearInterval(tick);
  };
  const run = () => {
    frame = 0;
    if (stopped) return;
    const result = check();
    if (result === "found") return stop();
    if (performance.now() > deadline) {
      stop();
      onTimeout();
      return;
    }
    if (result === "frame") schedule();
  };
  const schedule = () => {
    if (!frame && !stopped) frame = requestAnimationFrame(run);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "style", "disabled", "aria-busy", "aria-disabled", "aria-checked", "hidden", "inert", "open", "data-state"],
  });
  const tick = window.setInterval(schedule, 200);
  schedule();
  return stop;
}
