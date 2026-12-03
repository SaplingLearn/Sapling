"use client";
// The Tutor's page changes (New session, a course's page, a session) as one
// view transition (owner, 2026-12-03): the message box is the thing that
// persists. It travels from where it sits on the page to the session's
// composer at the foot of the conversation (and back), while the page it left
// fades out under it and the next one fades in. The browser does the moving:
// the two boxes share a `view-transition-name` (BOX, BOX_TEXT, BOX_SEND
// below), so it morphs one into the other; pageTransition.css times it.
//
// Where the browser has no view transitions, or the student asked for reduced
// motion, the change is applied at once and ChangeFade's fade is the whole of
// it. The change itself is never delayed past the next frame, and never lost:
// a transition the browser skips still runs its update.
import { flushSync } from "react-dom";
import "./pageTransition.css";

/** The page that changes: the Tutor's main column (its bar and its page). */
export const PAGE = "[view-transition-name:tutor-page]";
/** The message box's shell, on a page and in a session. */
export const BOX = "[view-transition-name:tutor-box]";
/** What is typed in it (or its placeholder): scaled as it travels, never stretched. */
export const BOX_TEXT = "[view-transition-name:tutor-box-text]";
/** Its Send button, which keeps its size the whole way. */
export const BOX_SEND = "[view-transition-name:tutor-box-send]";

type Transition = { ready?: Promise<unknown>; updateCallbackDone?: Promise<unknown>; finished?: Promise<unknown> };
type Doc = Document & { startViewTransition?: (update: () => void) => Transition };

const reduced = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// The box's parts and the custom property each one's flight reads
// (pageTransition.css): where it was, as an offset from where it now is.
const PARTS = [[BOX, "--tutor-box"], [BOX_TEXT, "--tutor-box-text"], [BOX_SEND, "--tutor-box-send"]] as const;
const places = () => PARTS.map(([name]) => document.getElementsByClassName(name)[0]?.getBoundingClientRect() ?? null);

/** Aim the flight: each part starts where it was (`from`) and ends where it
 *  is. A part on one page only has no flight (it fades where it stands). */
function aim(from: (DOMRect | null)[]) {
  const to = places();
  const root = document.documentElement.style;
  PARTS.forEach(([, prop], i) => {
    const a = from[i];
    const b = to[i];
    if (a && b) root.setProperty(`${prop}-move`, `${a.left - b.left}px ${a.top - b.top}px`);
    else root.removeProperty(`${prop}-move`);
  });
  const [a, b] = [from[0], to[0]];
  if (a && b && b.width > 0 && b.height > 0) root.setProperty("--tutor-box-size", `${a.width / b.width} ${a.height / b.height}`);
  else root.removeProperty("--tutor-box-size");
}

let flights = 0;

/** Apply `change` (the state updates of a page change) as a view transition.
 *  Resolves with what `change` returned, once it has run. */
export function pageTransition<T>(change: () => T): Promise<Awaited<T>> {
  const doc = document as Doc;
  if (typeof doc.startViewTransition !== "function" || reduced()) return Promise.resolve(change()) as Promise<Awaited<T>>;
  const from = places();
  const flight = ++flights;
  return new Promise<Awaited<T>>((resolve, reject) => {
    const t = doc.startViewTransition!(() => {
      try {
        let out!: T;
        // the browser draws the next page from the DOM as this returns
        flushSync(() => { out = change(); });
        aim(from);
        resolve(out as Awaited<T>);
      } catch (e) { reject(e); }
    });
    // a skipped transition (a hidden tab, a newer one starting) is not an error
    t.ready?.catch(() => {});
    t.updateCallbackDone?.catch(() => {});
    void t.finished?.catch(() => {}).then(() => { if (flight === flights) aim([null, null, null]); });
  });
}
