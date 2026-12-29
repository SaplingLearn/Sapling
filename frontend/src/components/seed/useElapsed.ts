"use client";
import React from "react";

/** Epoch ms of an ISO time or a number; null when neither parses. */
export function toEpochMs(at: string | number | null | undefined): number | null {
  if (at === null || at === undefined || at === "") return null;
  const ms = typeof at === "number" ? at : Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Milliseconds since `startedAt` (else since `active` first went true),
 * ticking once a second while `active`. Frozen when it stops.
 */
export function useElapsed(startedAt: string | number | null | undefined, active: boolean): number {
  const given = toEpochMs(startedAt);
  const [clock, setClock] = React.useState<{ start: number | null; now: number }>({ start: null, now: 0 });
  React.useEffect(() => {
    if (!active) return;
    const tick = () => setClock((c) => {
      const now = Date.now();
      return { start: c.start ?? now, now };
    });
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [active]);
  const start = given ?? clock.start;
  return start === null || clock.now === 0 ? 0 : Math.max(0, clock.now - start);
}

/** The clock, ticking once a second while `active` (0 until the first tick). */
export function useNow(active: boolean): number {
  const [now, setNow] = React.useState(0);
  React.useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
