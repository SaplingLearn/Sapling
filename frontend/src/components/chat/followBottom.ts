/**
 * How the conversation log follows its end (owner, 2026-12-06: "no snapping up
 * and down"; modelled on Trov's Ask conversation, its motion rule 7).
 *
 *   - Only the conversation moves the view. A new turn, a streamed line, a card
 *     growing at the end EASE the log to its bottom frame by frame — each frame
 *     covers `1 - e^(-dt/TAU)` of what is left — instead of jumping a line at a time.
 *     A session opening (or its history landing in an empty log) JUMPS there, and
 *     for a moment after (`SETTLE_*`) what still grows (lazy markdown, a diagram,
 *     maths) jumps with it rather than gliding through the whole history.
 *   - All of it only while the log is STUCK to its end: the student scrolling UP
 *     lets go, coming back to the bottom holds on again (`stickAfterScroll`).
 *     Sending a message holds on again too.
 *   - Something at the end SHRINKING (a card collapsing to its line, the thinking
 *     row giving way to a shorter answer) would let the browser clamp the view up
 *     in one frame. A cushion under the content takes what the clamp would have
 *     moved and glides it away, so the view settles instead of snapping
 *     (`cushionFor`). A view the clamp would not move (reading history) is left to
 *     the browser and its scroll anchoring.
 *   - The log getting shorter from below (the composer takes another line) moves
 *     the view down by what it lost while stuck, so the end stays where the eye was.
 *   - Focus moved inside the log by code (`focusInLog`) never jumps the view when
 *     the log is following its end and the control is in its last screenful (the
 *     ease brings it in); anywhere else the browser scrolls it into view as usual.
 *
 * Reduced motion: every ease is a jump and there is no cushion.
 */
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { MOTION, cssBezier } from "@/lib/designTokens";

/** Within this many px of the end the log counts as AT its bottom (sub-pixel layout, a rounding scrollTop). */
export const BOTTOM_SLACK = 4;
/** Within this many px of the end the ease is done: a fractional size can leave a gap no write closes. */
const EASE_DONE = 1;
/** The ease's time constant, ms: a streamed line glides in rather than lands. */
const BOTTOM_TAU = 110;
/** Keep easing this long after the last change asked for it (the gaps between streamed chunks). */
const BOTTOM_HOLD = 450;
/** A frame longer than this (a background tab) counts as this long, so the view never leaps. */
const MAX_FRAME = 64;
/** After a jump, growth within this long of the last growth still jumps (the opened history laying out)… */
const SETTLE_QUIET = 250;
/** …but never longer than this after the jump. */
const SETTLE_MAX = 2000;

export interface ScrollBox { top: number; height: number; client: number }

/** `stick` after a scroll event: a student scrolling UP (the top went up and the end is out of reach) lets go;
 *  reaching the end holds on; anything else keeps it. The ease's and the cushion's own scrolls only ever go down
 *  or land at the end, so they never let go. */
export function stickAfterScroll(stick: boolean, prevTop: number, s: ScrollBox): boolean {
  if (s.height - s.top - s.client <= BOTTOM_SLACK) return true;
  if (s.top < prevTop) return false;
  return stick;
}

/** How far one frame of the ease moves, given what is left (`gap`) and the frame's length (`dt`, ms). */
export function easeStep(gap: number, dt: number): number {
  if (gap <= EASE_DONE) return 0;
  const t = Math.min(Math.max(dt, 0), MAX_FRAME);
  return Math.min(gap, Math.max(1, gap * (1 - Math.exp(-t / BOTTOM_TAU))));
}

/** The cushion a shrink needs: how far the browser's clamp would pull the view up (`was`, where the view was; `maxTop`,
 *  the furthest it can scroll now) — none when the view was not that near the end, and none for a loss of a screenful
 *  or more (a conversation emptied or replaced: there is nothing to glide from). */
export function cushionFor(was: number, maxTop: number, lost: number, client: number): number {
  if (lost >= client) return 0;
  const pulled = was - maxTop;
  return pulled > 0.5 ? pulled : 0;
}

/** Whether something whose top is `offset` px down the log's content shows once the log is at its end. */
export function inLastScreen(offset: number, s: Pick<ScrollBox, "height" | "client">): boolean {
  return offset >= s.height - s.client - BOTTOM_SLACK;
}

function reducedMotion(): boolean {
  try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

const gap = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop;

/** The logs on screen, for `focusInLog`. */
const logs = new WeakMap<Element, { stuck: () => boolean; follow: () => void }>();

/** Focus `target`, a control inside a conversation log, without jumping the view: while the log follows its end
 *  and the control is in its last screenful, the log eases it in; otherwise (the student is reading history, the
 *  control is further up, or it is in no log) focus scrolls it into view as usual, so it is never off screen. */
export function focusInLog(target: HTMLElement | null | undefined): void {
  if (!target) return;
  let el = target.parentElement;
  while (el && !logs.has(el)) el = el.parentElement;
  const log = el && logs.get(el);
  if (el && log?.stuck()) {
    const offset = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (inLastScreen(offset, { height: el.scrollHeight, client: el.clientHeight })) {
      target.focus({ preventScroll: true });
      log.follow();
      return;
    }
  }
  target.focus();
}

/**
 * The log's follow-the-end behaviour. Put `scroll` on the scrolling element, `content` on the element that wraps
 * every row inside it, and `cushion` on an empty element right after `content`. Returns those refs, the scroll
 * handler and the moves: `jump` (a session opened), `ease` (the conversation grew), `hold` (the student sent).
 */
export function useFollowBottom() {
  const scroll = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const cushion = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  /** Where the view last was by the student's or this hook's doing — never by a clamp (see `onScroll`). */
  const lastTop = useRef(0);
  /** The content's height as the observer last saw it. */
  const bodyH = useRef(0);
  const easing = useRef<{ until: number; last: number } | null>(null);
  const settle = useRef<{ until: number; end: number } | null>(null);
  const cushionAnim = useRef<Animation | null>(null);

  const toEnd = useCallback((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }, []);

  const dropCushion = useCallback(() => {
    cushionAnim.current?.cancel();
    cushionAnim.current = null;
  }, []);

  const jump = useCallback(() => {
    const el = scroll.current;
    if (!el) return;
    easing.current = null;
    dropCushion();
    toEnd(el);
    stick.current = true;
    const now = performance.now();
    settle.current = { until: now + SETTLE_QUIET, end: now + SETTLE_MAX };
  }, [dropCushion, toEnd]);

  /** Bring the end in: at once while a jump is settling or motion is reduced, else easing. */
  const follow = useCallback(() => {
    const el = scroll.current;
    if (!el || !stick.current) return;
    const now = performance.now();
    const s = settle.current;
    if (s && now < s.until) { toEnd(el); s.until = Math.min(now + SETTLE_QUIET, s.end); return; }
    settle.current = null;
    if (reducedMotion() || typeof requestAnimationFrame !== "function") { toEnd(el); return; }
    if (easing.current) { easing.current.until = now + BOTTOM_HOLD; return; }
    const state = { until: now + BOTTOM_HOLD, last: now };
    easing.current = state;
    const step = () => {
      if (easing.current !== state) return;
      if (!el.isConnected || !stick.current) { easing.current = null; return; }
      const t = performance.now();
      const move = easeStep(gap(el), t - state.last);
      state.last = t;
      if (move > 0) {
        const before = el.scrollTop;
        el.scrollTop = before + move;
        // nothing moved it (a fractional end the box cannot reach): done, or it would write every frame forever
        if (el.scrollTop === before) { easing.current = null; return; }
        lastTop.current = el.scrollTop;
      }
      if (move > 0 || t < state.until) requestAnimationFrame(step);
      else easing.current = null;
    };
    requestAnimationFrame(step);
  }, [toEnd]);

  /** The conversation grew (a turn, a streamed line): ease to the end — the opening jump's settling is over. */
  const ease = useCallback(() => {
    settle.current = null;
    follow();
  }, [follow]);

  const onScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    // The content is shorter than the observer has seen: this scroll is the browser clamping the view to it, not
    // the student. The observer, still to run, puts the view back (or accepts the clamp) from `lastTop`.
    if (content.current && content.current.offsetHeight < bodyH.current) return;
    stick.current = stickAfterScroll(stick.current, lastTop.current, { top: el.scrollTop, height: el.scrollHeight, client: el.clientHeight });
    lastTop.current = el.scrollTop;
  }, []);

  /** Hold onto the end: the student just sent something. */
  const hold = useCallback(() => { stick.current = true; }, []);

  useLayoutEffect(() => {
    const el = scroll.current, body = content.current, pad = cushion.current;
    if (!el || !body) return;
    logs.set(el, { stuck: () => stick.current, follow });
    if (typeof ResizeObserver === "undefined") return () => { logs.delete(el); };
    bodyH.current = body.offsetHeight;
    let boxH = el.clientHeight;

    /** The content lost `lost` px and the view was at `was`: hold what the clamp took in the cushion and glide it
     *  away, or let the clamp stand. */
    const shrink = (was: number, lost: number) => {
      dropCushion();
      const held = pad && !reducedMotion() && typeof pad.animate === "function"
        ? cushionFor(was, el.scrollHeight - el.clientHeight, lost, el.clientHeight) : 0;
      if (pad && held > 0) {
        cushionAnim.current = pad.animate(
          [{ height: `${held}px` }, { height: "0px" }],
          { duration: MOTION.duration.slow * 1000, easing: cssBezier(MOTION.ease.out) },
        );
        el.scrollTop = was;
      } else if (gap(el) <= BOTTOM_SLACK) {
        stick.current = true; // the clamp left the view at the end
      }
      lastTop.current = el.scrollTop;
    };

    const ro = new ResizeObserver(() => {
      const nowBody = body.offsetHeight;
      const nowBox = el.clientHeight;
      if (nowBody > bodyH.current) follow();
      else if (nowBody < bodyH.current) shrink(lastTop.current, bodyH.current - nowBody);
      if (nowBox < boxH && stick.current) { el.scrollTop += boxH - nowBox; lastTop.current = el.scrollTop; }
      bodyH.current = nowBody;
      boxH = nowBox;
    });
    ro.observe(body);
    ro.observe(el);
    return () => { ro.disconnect(); logs.delete(el); dropCushion(); easing.current = null; };
  }, [follow, dropCushion]);

  return useMemo(() => ({ scroll, content, cushion, onScroll, ease, jump, hold }), [onScroll, ease, jump, hold]);
}
