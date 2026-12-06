"use client";

/**
 * The session clock, running (spec §9.5).
 *
 * `stopwatch.ts` is the arithmetic — banked time, pause, hide, the per-item
 * clamp — and it is pure so it can be tested without a timer. This is the
 * part that makes it move: one interval for the display, one heartbeat for
 * the server, and the window's own blur.
 *
 * **Two clocks, not one.** The session's total and the current item's time
 * are different measurements: the total is what the student sees, and the
 * per-item times are what §9.5 sends so the summary's time chart can say
 * which question cost them four minutes. Deriving one from the other would
 * mean losing the per-item breakdown the moment they paused.
 *
 * **Hiding is not pausing.** Hidden still counts; paused does not. They are
 * separate flags here for the same reason they are separate in the pure
 * module — one `visible` boolean doing both jobs is how a student loses
 * twenty minutes of credit by turning the clock off.
 *
 * **The heartbeat is fire-and-forget.** The server clamps what it is told
 * and the next beat corrects a dropped one, so surfacing a failed heartbeat
 * would interrupt a student mid-question over a number that self-heals.
 */

import React from "react";

import {
  HEARTBEAT_MS,
  type Stopwatch,
  elapsed,
  idle,
  itemMs as itemElapsed,
  pause as pauseWatch,
  start as startWatch,
} from "./stopwatch";

/** How often the DISPLAY redraws. The clock shows seconds; redrawing faster
 *  would re-render the whole question for a digit nobody can read. */
export const TICK_MS = 1000;

export interface Beat {
  elapsedMs: number;
  perItem: Record<string, number>;
  paused: boolean;
}

export interface StopwatchControls {
  elapsedMs: number;
  itemMs: number;
  paused: boolean;
  hidden: boolean;
  togglePaused: () => void;
  toggleHidden: () => void;
}

export interface UseStopwatchOptions {
  /** The session's `stopwatch_on`. Off means no clock at all — not a
   *  hidden one, which still counts. */
  on: boolean;
  /** True while a question is on screen. The preview, the loading screen
   *  and the summary are not time the student spent answering. */
  running: boolean;
  /** Resets the per-item clock. Null between items. */
  itemId: string | null;
  /** A resumed session's time so far, so the display does not restart at
   *  zero on a quiz they are halfway through. */
  bankedMs?: number;
  /** Every `TICK_MS`, for the machine. */
  onTick?: (elapsedMs: number, itemMs: number) => void;
  /** Every `HEARTBEAT_MS`, and on blur. */
  onBeat?: (beat: Beat) => void;
}

export function useQuizV2Stopwatch(opts: UseStopwatchOptions): StopwatchControls {
  const { on, running, itemId, bankedMs = 0, onTick, onBeat } = opts;

  const session = React.useRef<Stopwatch>(idle(bankedMs));
  const item = React.useRef<Stopwatch>(idle());
  const perItem = React.useRef<Record<string, number>>({});
  const lastBeat = React.useRef(0);
  const [paused, setPaused] = React.useState(false);
  const [hidden, setHidden] = React.useState(false);
  // What the display currently says. The refs hold the truth; this is the
  // last reading taken from them. Kept in STATE rather than recomputed on
  // render because reading the clock during render is impure — the same
  // component would render differently twice with no input changed.
  const [shown, setShown] = React.useState({ elapsedMs: bankedMs, itemMs: 0 });
  const read = React.useCallback(() => {
    const now = Date.now();
    setShown({
      elapsedMs: elapsed(session.current, now),
      itemMs: itemElapsed(item.current, now),
    });
  }, []);

  // Keep the callbacks current without restarting the interval: a timer
  // that resubscribes on every render drifts, and this one is a clock.
  const tickRef = React.useRef(onTick);
  const beatRef = React.useRef(onBeat);
  const live = on && running && !paused;
  // Read inside the item effect without making it a dependency: a pause
  // must not restart the item's clock, only stop it.
  const liveRef = React.useRef(live);

  // Synced in an effect, not during render: writing a ref while rendering
  // makes the render depend on when it happened. Declared FIRST so the
  // effects below, which run in order, already see this commit's values.
  React.useEffect(() => {
    tickRef.current = onTick;
    beatRef.current = onBeat;
    liveRef.current = live;
  });

  // A new question gets a new clock, started and drawn in the same commit.
  // Resetting without redrawing would leave the previous question's time on
  // screen until the next tick — a full second of a number that is wrong.
  React.useEffect(() => {
    item.current = liveRef.current ? startWatch(idle(), Date.now()) : idle();
    read();
  }, [itemId, read]);

  React.useEffect(() => {
    const now = Date.now();
    if (live) {
      session.current = startWatch(session.current, now);
      item.current = startWatch(item.current, now);
    } else {
      session.current = pauseWatch(session.current, now);
      item.current = pauseWatch(item.current, now);
    }
    read();
  }, [live, read]);

  React.useEffect(() => {
    if (!on) return undefined;
    // The first beat is due a full interval from now, not immediately: a
    // heartbeat on the first tick would report a one-second quiz before
    // the student had read the question.
    if (lastBeat.current === 0) lastBeat.current = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const total = elapsed(session.current, now);
      const thisItem = itemElapsed(item.current, now);
      if (itemId) perItem.current[itemId] = thisItem;
      tickRef.current?.(total, thisItem);
      setShown({ elapsedMs: total, itemMs: thisItem });
      if (now - lastBeat.current >= HEARTBEAT_MS) {
        lastBeat.current = now;
        beatRef.current?.({
          elapsedMs: total,
          perItem: { ...perItem.current },
          paused: !live,
        });
      }
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [on, itemId, live]);

  // A student who switches tabs mid-question is not answering it. Sending
  // on blur means the last thing the server heard is the truth even if the
  // tab is never brought back.
  React.useEffect(() => {
    if (!on) return undefined;
    const send = () => {
      const now = Date.now();
      beatRef.current?.({
        elapsedMs: elapsed(session.current, now),
        perItem: { ...perItem.current },
        paused: true,
      });
    };
    window.addEventListener("blur", send);
    return () => window.removeEventListener("blur", send);
  }, [on]);

  return {
    elapsedMs: shown.elapsedMs,
    itemMs: shown.itemMs,
    paused,
    hidden,
    togglePaused: () => setPaused((p) => !p),
    toggleHidden: () => setHidden((h) => !h),
  };
}
