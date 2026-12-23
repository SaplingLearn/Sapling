"use client";
/**
 * The Study hub's hand-off into a tool, as ONE arrival.
 *
 * The hub fades out (`.leaving`, study/useToolNav.ts) and the tool fades in
 * (`.tool-enter`, components.css). Before this module the "fades in" half was
 * a different thing per tool, and often two things: the route's loading.tsx
 * skeleton cut in with no motion, then the page's content replaced it and
 * rose in from nothing (Flashcards, a study guide), a quiz's first frame cut
 * in, and the Tutor faded in on its own shorter curve (`.fade-in`).
 *
 * Now the hub marks the hand-off (`markToolHandoff`) and every surface the
 * tool may paint first (the route's skeleton, the page's frame) is an
 * ARRIVAL HOST (`useToolArrival`):
 *   - the first host to mount after the mark plays `tool-enter`;
 *   - a host that replaces it while that is still running (the page taking
 *     over from its skeleton) plays the SAME animation from where it had got
 *     to (a negative `animation-delay`), so the eye sees one movement. The
 *     delay is measured when the host is put on screen, not when it is first
 *     rendered: React renders a page early while its data suspends, and a
 *     delay taken then restarts the arrival part-way back;
 *   - a host that mounts after it has finished takes nothing: the skeleton
 *     it replaces is the same frame.
 * Content inside a host that arrives later (a guide replacing its outline)
 * asks `useToolSettle`: nothing while the host is still arriving, the light
 * `fade-in` once it has, so a swap is never a second arrival.
 *
 * Without a mark (a full load, a link from anywhere but the hub) each surface
 * keeps the class it had (`fallback`). Module state, read once per mount: the
 * mark lives in this tab only and never reaches the server render, so a full
 * load hydrates exactly as before.
 */
import React from "react";

/** `.tool-enter`'s length (components.css `--tool-enter-dur`). */
export const TOOL_ENTER_MS = 450;
/** How long a mark waits for the tool's first paint (a route that compiles
 *  on first visit in dev, a slow network) before it is let go. */
const FIRST_PAINT_MS = 15_000;
/** How long after the arrival content may still be settling into it (a quiz
 *  being written, cards being made): past this a mount is not part of it. */
const SETTLE_MS = 120_000;

interface Handoff {
  /** Where the hub went: "/flashcards?course=c1&start=1". */
  href: string;
  markedAt: number;
  /** When the first host started `tool-enter`; null until one has. */
  startedAt: number | null;
}

let handoff: Handoff | null = null;

/** The hub is leaving for `href`: the next host to mount arrives. */
export function markToolHandoff(href: string, now: number = Date.now()): void {
  handoff = { href, markedAt: now, startedAt: null };
}

/** The live hand-off, or null (none, or too old to be this one). */
function live(now: number): Handoff | null {
  if (!handoff) return null;
  const age = handoff.startedAt === null ? now - handoff.markedAt : now - handoff.startedAt;
  if (age > (handoff.startedAt === null ? FIRST_PAINT_MS : SETTLE_MS)) handoff = null;
  return handoff;
}

/** Where the live hand-off is going, or null: lets a route's skeleton draw
 *  the frame that link will open on (Flashcards' `start=1`). */
export function handoffTarget(now: number = Date.now()): URL | null {
  const h = live(now);
  if (!h || typeof window === "undefined") return null;
  try {
    return new URL(h.href, window.location.origin);
  } catch {
    return null;
  }
}

/** How far into `tool-enter` a host mounting now is: 0 for the first, the
 *  time since the first for one that takes over while it runs, null when
 *  there is no hand-off or its arrival is over. */
export function arrivalElapsed(now: number = Date.now()): number | null {
  const h = live(now);
  if (!h) return null;
  if (h.startedAt === null) {
    h.startedAt = now;
    return 0;
  }
  const elapsed = now - h.startedAt;
  return elapsed < TOOL_ENTER_MS ? elapsed : null;
}

/** Whether a hand-off is live and its arrival has already played. */
function arrived(now: number): boolean {
  const h = live(now);
  return !!h && h.startedAt !== null && now - h.startedAt >= TOOL_ENTER_MS;
}

/** Whether a hand-off's arrival is playing now (begun, not yet over):
 *  content that would bring its own entrance lets the arrival carry it. */
export function toolArriving(now: number = Date.now()): boolean {
  if (typeof window === "undefined") return false;
  const h = live(now);
  return !!h && h.startedAt !== null && now - h.startedAt < TOOL_ENTER_MS;
}

/** Whether the tab is on the page the hand-off went to. Read only once its
 *  arrival is over, when the navigation has long been committed. */
function onTarget(): boolean {
  const target = handoffTarget();
  return !!target && target.pathname === window.location.pathname;
}

/** Tests only. */
export function resetToolHandoff(): void {
  handoff = null;
}

export interface ToolArrival {
  className: string;
  style?: React.CSSProperties;
}

/** A host taking over mid-arrival: `tool-enter`, delayed by the custom
 *  property its layout effect sets when it is put on screen. Only one host
 *  arrives at a time, so the property lives on the root. */
const CONTINUE = "tool-enter [animation-delay:var(--tool-arrival-delay,0ms)]";
const DELAY_VAR = "--tool-arrival-delay";

const useMountEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect;

const NONE: ToolArrival = { className: "" };

/**
 * An arrival host's class (and, taking over mid-way, its delay). `fallback`:
 * the class it carries when the hub did not send the student here.
 */
export function useToolArrival(fallback = ""): ToolArrival {
  const [arrival] = React.useState<ToolArrival>(() => {
    if (typeof window === "undefined") return { className: fallback };
    const now = Date.now();
    if (!live(now)) return { className: fallback };
    const elapsed = arrivalElapsed(now);
    if (elapsed === null) {
      // Over: the page that replaces its skeleton takes nothing. A page the
      // hand-off did not go to (the student moved on) keeps its own class.
      if (!onTarget()) { handoff = null; return { className: fallback }; }
      return NONE;
    }
    return elapsed > 0 ? { className: CONTINUE } : { className: "tool-enter" };
  });
  // A negative delay starts the animation part-way through: as far as the
  // arrival has got now, as the host goes on screen (past the end, it simply
  // shows the end).
  useMountEffect(() => {
    if (arrival.className !== CONTINUE || handoff?.startedAt == null) return;
    const elapsed = Math.min(Date.now() - handoff.startedAt, TOOL_ENTER_MS);
    document.documentElement.style.setProperty(DELAY_VAR, `-${elapsed}ms`);
  }, [arrival]);
  return arrival;
}

/**
 * Content inside an arrival host that replaces its outline: nothing while
 * the host is still arriving (it carries this content in with it), `fade-in`
 * after. `fallback` without a hand-off.
 */
export function useToolSettle(fallback: string): string {
  const [settle] = React.useState(() => {
    if (typeof window === "undefined") return fallback;
    const now = Date.now();
    if (!live(now)) return fallback;
    return arrived(now) ? "fade-in" : "";
  });
  return settle;
}
